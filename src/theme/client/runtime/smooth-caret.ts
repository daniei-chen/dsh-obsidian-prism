// SPDX-License-Identifier: GPL-3.0-only
// Portions adapted from Obsidian Prism smooth-caret.js, Copyright (C) RMvdesi.
// Modified 2026-12-12: native selection fallbacks, geometry and cancellable lifetime.
// Modified 2026-12-15: beta.10 break anchors, visibility and bounded layout reuse.
import { readPrismResizeBox, type PrismDomObservation } from './dom-observation.ts'

/**
 * FastDOM read/write-separated Smooth Typing Caret engine for DSH `[data-composer-card]`.
 *
 * Reads caret geometry from `[data-input-mirror]` (for `<textarea>`) or `Selection`
 * (for `[contenteditable="true"]`) in Phase A, snaps to device pixels (`dpr` <= 4),
 * hides when scrolled outside viewport bounds, and mutates `.ag-cs-smooth-caret`
 * transforms in Phase B with 55ms cubic-bezier glide and 420ms typing pause.
 */

/**
 * Snap a CSS pixel coordinate to the device pixel grid (`dpr` clamped to `[1, 4]`).
 * @param value - Coordinate value in CSS pixels.
 * @param dpr - Device pixel ratio.
 * @returns Device-pixel-snapped value rounded to 3 decimals.
 */
export function snapDevicePx(value: number, dpr = 1): number {
  const safeVal = Number.isFinite(value) ? value : 0
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? Math.min(4, dpr) : 1
  return Number((Math.round(safeVal * safeDpr) / safeDpr).toFixed(3))
}

interface CaretBox {
  visible: boolean
  left: number
  top: number
  height: number
}

interface CaretMeasurement {
  editor: HTMLElement
  host: HTMLElement
  focused: boolean
  box: CaretBox | null
  hostLeft: number
  hostTop: number
  scrollKey?: string
  selectionStamp?: readonly unknown[]
  empty?: boolean
}

const EDITOR_SELECTOR = '[data-composer-card] textarea, [data-composer-card] [contenteditable="true"]'
const BLOCK_RE = /^(P|DIV|BLOCKQUOTE|UL|OL|LI|PRE|H[1-6]|HR)$/i
const BLANK_RE = /^[\u200b\ufeff]*$/
const validRect = (rect: DOMRect | undefined | null): rect is DOMRect => Boolean(rect
  && Number.isFinite(rect.left) && Number.isFinite(rect.top) && Number.isFinite(rect.height) && rect.height > 0)
const isBlock = (node: Node): boolean => node.nodeType === 1 && BLOCK_RE.test(node.nodeName)
const isDecorator = (node: Node): boolean => node.nodeType === 1
  && node.nodeName !== 'BR'
  && (node as Element).matches('[contenteditable="false"], [data-lexical-decorator]')
type CaretBatch = Pick<PrismDomObservation, 'measure' | 'mutate' | 'observeSize'>

/** FastDOM smooth typing caret controller for composer editors. */
export class SmoothCaretController {
  private readonly caretNodes = new Map<HTMLElement, HTMLDivElement>()
  private readonly hostMarkers = new Map<HTMLElement, string | null>()
  private readonly editorMarkers = new Map<HTMLElement, string | null>()
  private readonly prevTransforms = new WeakMap<HTMLElement, string>()
  private readonly prevScroll = new WeakMap<HTMLElement, string | undefined>()
  private readonly prevEmpty = new WeakMap<HTMLElement, boolean | undefined>()
  private lastPaint?: { measurement: CaretMeasurement; at: number }
  private emptyAnchor?: { editor: HTMLElement; br: Element; metrics: string; x: number; y: number; height: number }
  private readonly transitionFrames = new Map<HTMLElement, number>()
  private typingTimer: ReturnType<typeof setTimeout> | null = null
  private typingCaret: HTMLElement | undefined
  private blinkAt = -Infinity
  private rafId = 0
  private pendingTyping = false
  private readonly batchKey = Symbol('smooth caret')
  private cancelMeasure: (() => void) | undefined
  private cancelMutate: (() => void) | undefined
  private enabled = true
  private destroyed = false
  private attached = false
  private paintEpoch = 0
  private composingEditor: HTMLElement | undefined
  private resizeTarget: HTMLElement | undefined
  private resizeHost: HTMLElement | null | undefined
  private resizeObserver: ResizeObserver | undefined
  private readonly sizeReleases: Array<() => void> = []
  private sizeEpoch = 0

  private readonly onInput = (event: Event): void => {
    const target = event.target as HTMLElement | null
    const input = event as InputEvent
    if (target?.nodeType !== 1 || !this.doc || !this.isEligible(target, this.doc)) return
    if (input.isComposing || input.inputType === 'insertCompositionText') {
      this.onCompositionStart(event)
    } else this.schedule(true)
  }

  private readonly onSelection = (): void => {
    this.queue(false)
  }

  private readonly onGeometryOrFocus = (): void => {
    this.schedule(false)
  }

  private readonly onCompositionStart = (event: Event): void => {
    const target = event.target as HTMLElement | null
    if (target?.nodeType !== 1 || !target.matches(EDITOR_SELECTOR)) return
    this.composingEditor = target
    this.cancelPendingPaint()
    this.syncNow()
  }

  private readonly onCompositionOrFocusEnd = (event: Event): void => {
    if (this.composingEditor === event.target) this.composingEditor = undefined
    this.schedule(false)
  }

  /**
   * @param doc - Target Document instance.
   */
  /* v8 ignore next -- SSR default document guard */
  constructor(
    private readonly doc: Document | undefined = typeof document === 'undefined' ? undefined : document,
    private readonly batch?: CaretBatch,
  ) {}

  /**
   * Enable or disable the smooth caret; disabling cleans up all caret DOM nodes.
   * @param nextEnabled - Whether smooth caret is active.
   */
  setEnabled(nextEnabled: boolean): void {
    if (this.destroyed) return
    this.enabled = nextEnabled
    if (!nextEnabled) {
      this.watchEditorSize(undefined)
      this.cancelPendingPaint()
      this.clearDom()
    } else {
      this.schedule(false)
    }
  }

  /** Attach input, selection, scroll, and focus listeners to the document. */
  attach(): void {
    /* v8 ignore next -- destroyed/SSR guard */
    if (this.destroyed || this.doc === undefined || this.attached) return
    this.attached = true
    this.doc.addEventListener('input', this.onInput, true)
    this.doc.addEventListener('selectionchange', this.onSelection, true)
    this.doc.addEventListener('focusin', this.onGeometryOrFocus, true)
    this.doc.addEventListener('focusout', this.onCompositionOrFocusEnd, true)
    this.doc.addEventListener('compositionstart', this.onCompositionStart, true)
    this.doc.addEventListener('compositionend', this.onCompositionOrFocusEnd, true)
    this.doc.addEventListener('scroll', this.onGeometryOrFocus, true)
    this.doc.addEventListener('visibilitychange', this.onGeometryOrFocus)
    this.doc.defaultView?.addEventListener('resize', this.onGeometryOrFocus)
    this.doc.defaultView?.addEventListener('ag-prism-composer-geom-dirty', this.onGeometryOrFocus)
  }

  /** Detach event listeners and remove all rendered smooth caret nodes. */
  destroy(): void {
    this.destroyed = true
    /* v8 ignore next -- SSR guard */
    if (this.doc !== undefined) {
      this.doc.removeEventListener('input', this.onInput, true)
      this.doc.removeEventListener('selectionchange', this.onSelection, true)
      this.doc.removeEventListener('focusin', this.onGeometryOrFocus, true)
      this.doc.removeEventListener('focusout', this.onCompositionOrFocusEnd, true)
      this.doc.removeEventListener('compositionstart', this.onCompositionStart, true)
      this.doc.removeEventListener('compositionend', this.onCompositionOrFocusEnd, true)
      this.doc.removeEventListener('scroll', this.onGeometryOrFocus, true)
      this.doc.removeEventListener('visibilitychange', this.onGeometryOrFocus)
      this.doc.defaultView?.removeEventListener('resize', this.onGeometryOrFocus)
      this.doc.defaultView?.removeEventListener('ag-prism-composer-geom-dirty', this.onGeometryOrFocus)
    }
    this.composingEditor = undefined
    this.watchEditorSize(undefined)
    this.cancelPendingPaint()
    this.clearDom()
  }

  private cancelPendingPaint(): void {
    this.lastPaint = undefined
    this.emptyAnchor = undefined
    this.cancelFrames()
    this.clearTyping()
    this.pendingTyping = false
  }

  private cancelFrames(): void {
    this.paintEpoch++
    this.cancelMeasure?.(); this.cancelMeasure = undefined
    this.cancelMutate?.(); this.cancelMutate = undefined
    for (const [caret, frame] of this.transitionFrames) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame)
      caret.style.transition = ''
    }
    this.transitionFrames.clear()
    if (this.rafId !== 0 && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.rafId)
    this.rafId = 0
  }

  private clearTyping(): void {
    if (this.typingTimer !== null) {
      clearTimeout(this.typingTimer)
      this.typingTimer = null
    }
    this.typingCaret?.removeAttribute('data-ag-cs-caret-typing')
    this.typingCaret = undefined
  }

  private watchEditorSize(editor: HTMLElement | undefined): void {
    if (editor === this.resizeTarget && editor?.parentElement === this.resizeHost) return
    this.resizeObserver?.disconnect()
    this.resizeObserver = undefined
    for (const release of this.sizeReleases.splice(0)) release()
    this.resizeTarget = editor
    this.resizeHost = editor?.parentElement
    const epoch = ++this.sizeEpoch
    if (editor === undefined) return
    const targets = new Set([editor, editor.parentElement, editor.closest('[data-input-scroll]'), editor.closest('[data-composer-card]')])
    const sizes = new Map<Element, { width: number; height: number; source: string }>()
    const onResize = (target: Element, entry?: ResizeObserverEntry) => {
      if (this.sizeEpoch !== epoch || this.resizeTarget !== editor || !editor.isConnected) return
      const size = readPrismResizeBox(entry), previous = sizes.get(target)
      if (size && previous?.source === size.source && Math.abs(size.width - previous.width) < 0.5
        && Math.abs(size.height - previous.height) < 0.5) return
      if (size) sizes.set(target, size)
      else sizes.delete(target)
      this.schedule(false)
    }
    try {
      if (this.batch?.observeSize) {
        for (const target of targets) if (target) this.sizeReleases.push(this.batch.observeSize(target, entry => onResize(target, entry)))
      } else if (typeof ResizeObserver === 'function') {
        this.resizeObserver = new ResizeObserver(entries => {
          if (!entries?.length) onResize(editor)
          else for (const entry of entries) onResize(entry.target, entry)
        })
        for (const target of targets) if (target) this.resizeObserver.observe(target)
      }
    } catch {
      // Input, selection and window events still work if size observation is unavailable.
      this.resizeObserver?.disconnect(); this.resizeObserver = undefined
      for (const release of this.sizeReleases.splice(0)) release()
    }
  }

  /**
   * Schedule a FastDOM measure-then-mutate pass.
   * @param isTyping - Whether triggered by typing input (pauses blink for 420ms).
   */
  schedule(isTyping = false): void {
    // Explicit refreshes and geometry/input events always win over a coalesced selectionchange.
    this.lastPaint = undefined
    this.queue(isTyping)
  }

  private queue(isTyping: boolean): void {
    /* v8 ignore next -- destroyed/disabled/SSR guard */
    const doc = this.doc
    if (this.destroyed || !this.enabled || doc === undefined) return
    if (isTyping) this.pendingTyping = true
    const batch = this.batch
    if (batch) {
      if (this.cancelMeasure) return
      this.cancelMutate?.(); this.cancelMutate = undefined
      const epoch = ++this.paintEpoch
      this.cancelMeasure = batch.measure(this.batchKey, () => {
        if (!this.canPaint(epoch)) return
        this.cancelMeasure = undefined
        if (this.canSkipSelection(doc)) return
        const measurements = this.measureAll(doc)
        const typing = this.pendingTyping
        this.cancelMutate = batch.mutate(this.batchKey, () => {
          if (!this.canPaint(epoch)) return
          this.cancelMutate = undefined
          this.pendingTyping = false
          this.watchEditorSize(measurements.find(measurement => measurement.focused && this.isEligible(measurement.editor, doc))?.editor)
          this.applyAll(measurements, typing, doc)
        })
      })
      return
    }
    if (this.rafId !== 0) return
    if (typeof requestAnimationFrame === 'function') {
      const epoch = this.paintEpoch
      this.rafId = requestAnimationFrame(() => {
        if (!this.canPaint(epoch)) return
        this.rafId = 0
        if (!this.canSkipSelection(doc)) this.syncNow()
      })
    } else if (!this.canSkipSelection(doc)) this.syncNow()
  }

  /**
   * Synchronously execute Phase A (measure) then Phase B (mutate) for all composer editors.
   * @param isTyping - Whether to mark typing state.
   */
  syncNow(isTyping = false): void {
    /* v8 ignore next -- destroyed/disabled/SSR guard */
    if (this.destroyed || !this.enabled || this.doc === undefined) return
    isTyping ||= this.pendingTyping
    this.pendingTyping = false
    this.cancelFrames()
    const measurements = this.measureAll(this.doc)
    this.watchEditorSize(measurements.find(measurement => measurement.focused)?.editor)
    this.applyAll(measurements, isTyping, this.doc)
  }

  private canPaint(epoch: number): boolean {
    return !this.destroyed && this.enabled && this.paintEpoch === epoch
  }

  private isEligible(editor: HTMLElement, doc: Document): boolean {
    const active = doc.activeElement
    return !doc.hidden && editor.isConnected && editor.ownerDocument === doc && editor.matches(EDITOR_SELECTOR)
      && (active === editor || active !== null && editor.contains(active)) && editor !== this.composingEditor
      && (active === editor || active?.closest('input, textarea, button, select, [contenteditable="false"]') === null)
      && !editor.matches('textarea:is(:disabled, [readonly])')
      && !editor.closest('[hidden], [aria-hidden="true"], [inert]')
  }

  private selectionStamp(editor: HTMLElement, doc: Document): readonly unknown[] {
    const host = editor.parentElement
    const context = [doc.defaultView?.devicePixelRatio, doc.activeElement, host?.parentElement,
      host?.className, host?.getAttribute('style'), editor.className, editor.getAttribute('style'), editor.dir,
      editor.childNodes.length, editor.firstChild, editor.lastChild]
    if (editor.tagName === 'TEXTAREA') {
      const textarea = editor as HTMLTextAreaElement
      const mirror = host?.querySelector('[data-input-mirror]')
      return [...context, textarea.selectionStart, textarea.selectionEnd, textarea.value, mirror, mirror?.firstChild?.nodeValue]
    }
    const selection = doc.getSelection()
    if (!selection?.rangeCount) {
      // A native editor can replace a nested placeholder without moving the
      // outer paragraph or creating a selection. Recheck the empty line too.
      const line = editor.firstChild, child = line?.firstChild
      return [...context, line?.childNodes.length, child, child?.childNodes.length, child?.firstChild,
        line?.nodeValue, child?.nodeValue, child?.firstChild?.nodeValue]
    }
    const range = selection.getRangeAt(0)
    const node = range.startContainer, parent = node === editor ? null : node.parentNode
    const previous = node.nodeType === 1 && range.startOffset > 0 ? node.childNodes[range.startOffset - 1]
      : node === editor ? null : node.previousSibling ?? (parent && parent !== editor && !isBlock(parent) ? parent.previousSibling : null)
    return [...context, selection.rangeCount, node, range.startOffset, range.endContainer, range.endOffset, range.collapsed,
      node.nodeValue, node.childNodes.length, parent, parent?.childNodes.length, parent === editor ? null : parent?.parentNode?.childNodes.length,
      previous, previous?.nodeValue, previous?.childNodes.length, previous?.firstChild?.nodeValue]
  }

  private selectionUnchanged(measurement: CaretMeasurement, doc: Document): boolean {
    try {
      const now = this.selectionStamp(measurement.editor, doc), previous = measurement.selectionStamp
      return previous !== undefined && now.length === previous.length && now.every((value, index) => value === previous[index])
    } catch { return false }
  }

  private scrollKey(editor: HTMLElement, host: HTMLElement, left = host.scrollLeft, top = host.scrollTop): string {
    return `${editor.scrollLeft},${editor.scrollTop},${left},${top}`
  }

  private canSkipSelection(doc: Document): boolean {
    if (!this.lastPaint || this.pendingTyping) return false
    const { measurement, at } = this.lastPaint, age = Date.now() - at
    const { editor, host } = measurement, caret = this.caretNodes.get(host)
    return age >= 0 && age < 250 && editor.parentElement === host && this.isEligible(editor, doc)
      && caret?.parentElement === host && !caret.hidden && caret.getAttribute('data-ag-cs-caret-visible') === '1'
      && editor.getAttribute('data-ag-cs-smooth-caret') === '1' && this.selectionUnchanged(measurement, doc)
      && measurement.scrollKey === this.scrollKey(editor, host)
  }

  private measureAll(doc: Document): CaretMeasurement[] {
    // Only a committed paint may suppress work. A changed selection, including
    // a large jump, always gets fresh geometry rather than a cached rectangle.
    this.lastPaint = undefined
    if (this.emptyAnchor && !this.isEligible(this.emptyAnchor.editor, doc)) this.emptyAnchor = undefined
    const editors = doc.querySelectorAll<HTMLElement>(EDITOR_SELECTOR)
    const results: CaretMeasurement[] = []
    for (const editor of editors) {
      const host = editor.parentElement
      /* v8 ignore next -- editor always has parent inside [data-composer-card] */
      if (host === null) continue
      if (!this.isEligible(editor, doc)) {
        results.push({ editor, host, focused: false, box: null, hostLeft: 0, hostTop: 0 })
        continue
      }
      try {
        const hostRect = host.getBoundingClientRect()
        if (!Number.isFinite(hostRect.left) || !Number.isFinite(hostRect.top)) throw new Error('Unavailable caret host geometry')
        const hostLeft = host.clientLeft, scrollLeft = host.scrollLeft, scrollTop = host.scrollTop
        const box = this.measureCaretBox(editor, doc, hostRect, hostLeft)
        results.push({
          editor,
          host,
          focused: true,
          box,
          hostLeft: hostRect.left + hostLeft - scrollLeft,
          hostTop: hostRect.top + host.clientTop - scrollTop,
          scrollKey: this.scrollKey(editor, host, scrollLeft, scrollTop),
          selectionStamp: this.selectionStamp(editor, doc),
          empty: editor.tagName === 'TEXTAREA' ? (editor as HTMLTextAreaElement).value.length === 0 : !this.hasContent(editor),
        })
      } catch {
        // A retired/unsupported Range must release the native caret, not freeze it hidden.
        results.push({ editor, host, focused: false, box: null, hostLeft: 0, hostTop: 0 })
      }
    }
    return results
  }

  private measureCaretBox(
    editor: HTMLElement, doc: Document, hostRect = editor.parentElement!.getBoundingClientRect(), hostBorder = editor.parentElement!.clientLeft,
  ): CaretBox {
    const host = editor.parentElement!
    const scrollContainer = editor.closest('[data-input-scroll]') ?? editor
    const edRect = editor.getBoundingClientRect()
    const boundsRect = scrollContainer === editor ? edRect : scrollContainer === host ? hostRect : scrollContainer.getBoundingClientRect()
    const cs = typeof getComputedStyle === 'function' ? getComputedStyle(editor) : null
    const padL = Number.parseFloat(cs?.paddingLeft || '16') || 0
    const padT = Number.parseFloat(cs?.paddingTop || '4') || 0
    const padR = Number.parseFloat(cs?.paddingRight || '0') || 0
    const fontSize = Number.parseFloat(cs?.fontSize || '14') || 14
    const lineHeight = Number.parseFloat(cs?.lineHeight || '22') || 22
    const glyphHeight = Math.max(16, Math.min(24, Math.round(fontSize * 1.28)))
    const emptyTop = padT + Math.max(0, Math.round((Math.min(28, lineHeight) - glyphHeight) / 2))
    const metrics = `${fontSize}:${lineHeight}:${padL}:${padT}:${padR}:${cs?.direction}`
    const anchor = this.emptyAnchor
    if (anchor && (anchor.editor !== editor || anchor.metrics !== metrics || !this.isEmptyBreak(editor, anchor.br))) {
      this.emptyAnchor = undefined
    }
    const invisible = (): CaretBox => ({ visible: false, left: 0, top: 0, height: lineHeight })

    const checkBounds = (box: CaretBox): CaretBox => {
      /* v8 ignore next -- invisible boxes already returned early */
      if (!box.visible) return box
      if (![box.left, box.top, box.height].every(Number.isFinite) || box.height <= 0) return invisible()
      if (scrollContainer.scrollHeight > scrollContainer.clientHeight + 2 && boundsRect.height > 0) {
        /* v8 ignore next -- upper-scroll clip fallback */
        if (box.top < boundsRect.top - 4 || box.top + box.height > boundsRect.bottom + 6) {
          return { visible: false, left: 0, top: 0, height: box.height }
        }
      }
      // A collapsed Range after trailing spaces may extend beyond the editor's
      // visible inline area. Keep the 2px stroke inside the input at any DPI.
      const clips = [
        { rect: edRect, width: editor.clientWidth, border: editor.clientLeft },
        { rect: hostRect, width: host.clientWidth, border: hostBorder },
      ]
      if (scrollContainer !== editor && scrollContainer !== host) {
        clips.push({ rect: boundsRect, width: scrollContainer.clientWidth, border: scrollContainer.clientLeft })
      }
      const visible = clips.filter(clip => clip.rect.width > 0)
      if (visible.length) {
        const left = Math.max(...visible.map(clip => clip.rect.left + clip.border))
        const right = Math.min(...visible.map(clip => clip.rect.left + clip.border + (clip.width || clip.rect.width)))
        return { ...box, left: Math.max(left, Math.min(box.left, right - padR - 2)) }
      }
      return box
    }

    if (editor.tagName === 'TEXTAREA') {
      const textarea = editor as HTMLTextAreaElement
      if (textarea.selectionStart !== textarea.selectionEnd) {
        return { visible: false, left: 0, top: 0, height: lineHeight }
      }
      const mirror = editor.parentElement?.querySelector<HTMLElement>('[data-input-mirror]')
      if (mirror !== null && mirror !== undefined) {
        const textNode = mirror.firstChild
        /* v8 ignore next -- textNode always present when mirror has text */
        const offset = Math.min(textarea.selectionStart, textNode?.textContent?.length ?? 0)
        if (textNode !== null && textNode.nodeType === 3) {
          try {
            const range = doc.createRange()
            range.setStart(textNode, offset)
            range.setEnd(textNode, offset)
            const rect = range.getBoundingClientRect()
            if (validRect(rect)) {
              return checkBounds({
                visible: true,
                left: rect.left,
                top: rect.top,
                height: Math.min(28, rect.height),
              })
            }
          } catch {
            // Fall through to metric fallback.
          }
        }
      }
      const before = textarea.value.slice(0, textarea.selectionStart)
      const lines = before.split('\n')
      const lineIdx = Math.max(0, lines.length - 1)
      /* v8 ignore next -- lines[lineIdx] always defined for split('\n') */
      const colChars = (lines[lineIdx] ?? '').length
      return checkBounds({
        visible: true,
        left: edRect.left + padL + colChars * fontSize * 0.55 - textarea.scrollLeft,
        top: edRect.top + padT + lineIdx * lineHeight - textarea.scrollTop,
        height: Math.max(16, Math.min(26, lineHeight)),
      })
    }

    const sel = doc.getSelection()
    if (sel !== null && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0)
      if (!range.collapsed) return { visible: false, left: 0, top: 0, height: lineHeight }
      if (!editor.contains(range.startContainer)) return invisible()
      const node = range.startContainer, offset = range.startOffset
      const parent = node.nodeType === 1 ? node as Element : node.parentElement
      const chip = parent?.closest('[contenteditable="false"], [data-lexical-decorator]')
      const previous = node.nodeType === 1 && offset > 0 ? node.childNodes[offset - 1] : undefined
      const rtl = cs?.direction === 'rtl'
      // Lexical may place a collapsed range inside a decorator's final glyph.
      // The insertion edge belongs outside the atom's padding.
      const atom = chip && chip !== editor && editor.contains(chip) ? chip
        : previous?.nodeType === 1 && (isDecorator(previous) || !isBlock(previous)) && previous.nodeName !== 'BR' ? previous as Element : null
      const atomEdge = atom && this.elementEdge(atom, true, rtl, glyphHeight)
      const followsBlock = atom && atom === previous && isBlock(atom)
      if (atomEdge && !followsBlock) return checkBounds(atomEdge)
      const measured = this.rangeRect(range)
      // A native insertion point on the next line wins over a block decorator.
      if (atomEdge && (!measured || measured.top < atomEdge.top + atomEdge.height - 2)) return checkBounds(atomEdge)
      if (measured) {
        if (!atom && (offset === 0 || node.nodeType === 3 && BLANK_RE.test(node.nodeValue ?? '')
          || previous?.nodeType === 3 && BLANK_RE.test(previous.nodeValue ?? ''))) {
          const edge = this.measureSelectionEdge(range, rtl, editor, glyphHeight, true)
          if (edge && Math.abs(measured.top - edge.top) < Math.max(glyphHeight, edge.height)
            && (rtl ? measured.left > edge.left + 2 : measured.left < edge.left - 2)) {
            return checkBounds({ visible: true, left: edge.left + (rtl ? -1 : 1), top: measured.top, height: measured.height })
          }
        }
        return checkBounds({ visible: true, left: measured.left, top: measured.top, height: measured.height })
      }
      const breakBox = (br: Element, left: number, top: number, height: number): CaretBox => {
        // Only a solitary placeholder is a reusable empty line. Never carry the
        // position of a later line into a cleared editor.
        if (height < 36 && edRect.height > 0 && this.isEmptyBreak(editor, br)) {
          this.emptyAnchor = { editor, br, metrics, x: left - edRect.left, y: top - edRect.top, height }
        }
        return checkBounds({ visible: true, left, top, height })
      }
      const current = node.nodeName === 'BR' ? node : node.nodeType === 1 ? node.childNodes[offset] : undefined
      if (current?.nodeName === 'BR') {
        const r = (current as Element).getBoundingClientRect()
        if (validRect(r)) return breakBox(current as Element, r.left, r.top, r.height)
      }
      if (previous?.nodeName === 'BR') {
        const br = previous as Element, r = br.getBoundingClientRect()
        if (validRect(r)) {
          const managed = br.hasAttribute('data-lexical-managed-linebreak') || node.childNodes.length === 1
          const parentRect = node === editor ? edRect : (node as Element).getBoundingClientRect()
          return breakBox(br, parentRect.left > 0 ? parentRect.left : r.left, managed ? r.top : r.bottom, r.height)
        }
      }
      // Empty native anchor text can follow an inline chip. Walk only the
      // current block, with a bound, instead of fabricating a top-left caret.
      const edge = this.measureSelectionEdge(range, rtl, editor, glyphHeight)
      if (edge) return checkBounds(edge)
      if (node.nodeType === 1 && node !== editor && offset === 0) {
        const r = (node as Element).getBoundingClientRect()
        if (validRect(r)) return checkBounds({ visible: true, left: r.left, top: r.top, height: Math.min(glyphHeight, r.height) })
      }
    }

    if (this.hasContent(editor)) return invisible()
    if (this.emptyAnchor) {
      const anchor = this.emptyAnchor
      return checkBounds({ visible: true, left: edRect.left + anchor.x, top: edRect.top + anchor.y, height: anchor.height })
    }
    return checkBounds({ visible: true, left: edRect.left + padL, top: edRect.top + emptyTop, height: glyphHeight })
  }

  private isEmptyBreak(editor: HTMLElement, br: Element): boolean {
    let child: Node = editor
    for (let depth = 0; depth < 3 && child.childNodes.length === 1; depth++) {
      child = child.firstChild!
      if (child === br) return true
      if (isDecorator(child)) break
    }
    return false
  }

  private hasContent(editor: HTMLElement): boolean {
    const stack: Node[] = [editor]
    let seen = 0
    while (stack.length) {
      const node = stack.pop()!
      if (node !== editor && (isDecorator(node) || node.nodeType === 3 && !BLANK_RE.test(node.nodeValue ?? ''))) return true
      seen += node.childNodes.length
      if (seen >= 64) return true
      stack.push(...node.childNodes)
    }
    return false
  }

  private rangeRect(range: Range): DOMRect | undefined {
    const rects = typeof range.getClientRects === 'function' ? Array.from(range.getClientRects()).filter(validRect) : []
    const rect = rects.at(-1) ?? (typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect() : undefined)
    return validRect(rect) ? rect : undefined
  }

  private elementEdge(element: Element, after: boolean, rtl: boolean, glyphHeight: number): CaretBox | null {
    const rects = Array.from(element.getClientRects()).filter(rect => validRect(rect) && rect.width > 0)
    const r = (after ? rects.at(-1) : rects[0]) ?? element.getBoundingClientRect()
    if (!validRect(r) || r.width <= 0) return null
    const height = Math.min(glyphHeight, r.height)
    return { visible: true, left: after !== rtl ? r.right : r.left, top: r.top + (r.height - height) / 2, height }
  }

  private measureSelectionEdge(range: Range, rtl: boolean, editor: HTMLElement, glyphHeight: number, elementOnly = false): CaretBox | null {
    let node = range.startContainer
    let offset = range.startOffset
    let after = offset > 0
    const previous = node.nodeType === 1 && offset > 0 ? node.childNodes[offset - 1] : null
    if (previous?.nodeType === 3 || node.nodeType === 3 && (offset === 0 || BLANK_RE.test(node.textContent ?? '')) || node.nodeType === 1 && offset === 0) {
      let found: Node | undefined
      if (previous) {
        node = previous
        if (!BLANK_RE.test(previous.nodeValue ?? '')) found = previous
      }
      for (let steps = 0; !found && node !== editor && steps < 24; steps++) {
        if (isBlock(node)) break
        if (node.previousSibling) {
          node = node.previousSibling
          if (node.nodeName === 'BR' || isBlock(node) && !isDecorator(node)) break
          if (node.nodeType === 3 && BLANK_RE.test(node.textContent ?? '')) continue
          found = node; break
        }
        if (!node.parentNode) break
        node = node.parentNode
      }
      if (!found) return null
      node = found
      if (node.nodeType === 1) return this.elementEdge(node as Element, true, rtl, glyphHeight)
      offset = node.nodeType === 3 ? (node.textContent ?? '').replace(/[\u200b\ufeff]+$/, '').length : node.childNodes.length
      after = true
    }
    if (elementOnly || typeof range.cloneRange !== 'function') return null
    const fragment = range.cloneRange()
    if (node.nodeType === 3) {
      const length = node.textContent?.length ?? 0
      if (length === 0) return null
      if (node !== range.startContainer) {
        fragment.setStart(node, offset); fragment.collapse(true)
        const end = this.rangeRect(fragment)
        if (end) return { visible: true, left: end.left, top: end.top, height: Math.min(28, end.height) }
      }
      fragment.setStart(node, after ? offset - 1 : 0)
      fragment.setEnd(node, after ? offset : 1)
    } else {
      const adjacent = node.childNodes[after ? offset - 1 : offset]
      if (!adjacent) return null
      if (adjacent.nodeName === 'BR' || isBlock(adjacent) && !isDecorator(adjacent)) return null
      fragment.selectNode(adjacent)
      // Range rects include descendants after an inline atom's own box. The
      // insertion point belongs outside its padding, not at its final glyph.
      if (adjacent.nodeType === 1) return this.elementEdge(adjacent as Element, after, rtl, glyphHeight)
    }
    const rect = this.rangeRect(fragment)
    if (!rect) return null
    return { visible: true, left: after !== rtl ? rect.right : rect.left, top: rect.top, height: Math.min(28, rect.height) }
  }

  private applyAll(measurements: readonly CaretMeasurement[], isTyping: boolean, doc: Document): void {
    if (!this.enabled || this.destroyed) return
    const liveHosts = new Set(measurements.filter(m => m.editor.isConnected && m.editor.parentElement === m.host).map(m => m.host))
    for (const host of this.caretNodes.keys()) if (!liveHosts.has(host)) this.releaseHost(host)
    const liveEditors = new Set(measurements.map(m => m.editor))
    for (const editor of this.editorMarkers.keys()) if (!liveEditors.has(editor)) this.restoreEditor(editor)
    /* v8 ignore next -- SSR window fallback */
    const dpr = doc.defaultView?.devicePixelRatio || 1
    for (const m of measurements) {
      if (!m.focused || m.box === null || !m.box.visible || !this.isEligible(m.editor, doc) || m.editor.parentElement !== m.host
        || !this.selectionUnchanged(m, doc)) {
        this.restoreEditor(m.editor)
        const caret = this.caretNodes.get(m.host)
        if (caret !== undefined) {
          // The opacity blink keyframes override ordinary opacity rules.
          if (!caret.hidden) caret.hidden = true
          this.setAttr(caret, 'data-ag-cs-caret-visible', '0')
          if (this.typingCaret === caret) this.clearTyping()
        }
        continue
      }

      const caret = this.ensureCaretNode(m.host, doc)
      if (caret.hidden) caret.hidden = false
      const relX = snapDevicePx(m.box.left - m.hostLeft, dpr)
      const relY = snapDevicePx(m.box.top - m.hostTop, dpr)
      const height = Math.max(15, snapDevicePx(m.box.height, dpr))
      const transform = `translate3d(${relX}px, ${relY}px, 0)`
      const previous = this.prevTransforms.get(caret)
      const moved = previous !== undefined && previous !== transform
      const wasVisible = caret.getAttribute('data-ag-cs-caret-visible') === '1'

      if (m.editor.getAttribute('data-ag-cs-smooth-caret') !== '1') {
        if (!this.editorMarkers.has(m.editor)) this.editorMarkers.set(m.editor, m.editor.getAttribute('data-ag-cs-smooth-caret'))
        m.editor.setAttribute('data-ag-cs-smooth-caret', '1')
      }
      if (!wasVisible || this.prevScroll.get(caret) !== m.scrollKey || m.empty && this.prevEmpty.get(caret) === false) {
        caret.style.transition = 'none'
        const pending = this.transitionFrames.get(caret)
        if (pending !== undefined && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(pending)
        if (typeof requestAnimationFrame === 'function') {
          const frame = requestAnimationFrame(() => {
            if (this.transitionFrames.get(caret) !== frame) return
            this.transitionFrames.delete(caret)
            if (this.caretNodes.get(m.host) === caret && caret.parentElement === m.host) caret.style.transition = ''
          })
          this.transitionFrames.set(caret, frame)
        } else caret.style.transition = ''
      }
      if (previous !== transform) {
        caret.style.transform = transform
        this.prevTransforms.set(caret, transform)
      }
      this.prevScroll.set(caret, m.scrollKey)
      this.prevEmpty.set(caret, m.empty)
      if (caret.style.height !== `${height}px`) caret.style.height = `${height}px`
      this.setAttr(caret, 'data-ag-cs-caret-visible', '1')
      if (measurements.length === 1) this.lastPaint = { measurement: m, at: Date.now() }

      const duration = isTyping ? 420 : wasVisible && moved && Date.now() - this.blinkAt >= 60 ? 220 : 0
      if (duration) {
        this.clearTyping()
        this.typingCaret = caret
        this.blinkAt = Date.now()
        this.setAttr(caret, 'data-ag-cs-caret-typing', '1')
        this.typingTimer = setTimeout(() => {
          this.clearTyping()
        }, duration)
      }
    }
  }

  private ensureCaretNode(host: HTMLElement, doc: Document): HTMLDivElement {
    let caret = this.caretNodes.get(host)
    if (caret !== undefined && caret.parentElement === host) return caret
    if (caret) this.releaseHost(host)
    caret = doc.createElement('div')
    caret.className = 'ag-cs-smooth-caret'
    caret.setAttribute('aria-hidden', 'true')
    caret.setAttribute('data-ag-no-i18n', '')
    caret.setAttribute('data-ag-cs-caret-visible', '0')
    this.hostMarkers.set(host, host.getAttribute('data-ag-cs-caret-host'))
    this.setAttr(host, 'data-ag-cs-caret-host', '1')
    host.appendChild(caret)
    this.caretNodes.set(host, caret)
    return caret
  }

  private clearDom(): void {
    for (const host of this.caretNodes.keys()) this.releaseHost(host)
    for (const editor of this.editorMarkers.keys()) this.restoreEditor(editor)
  }

  private releaseHost(host: HTMLElement): void {
    const caret = this.caretNodes.get(host)
    if (caret === this.typingCaret) this.clearTyping()
    const frame = caret && this.transitionFrames.get(caret)
    if (frame !== undefined && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame)
    if (caret) this.transitionFrames.delete(caret)
    caret?.remove()
    this.caretNodes.delete(host)
    const marker = this.hostMarkers.get(host)
    if (marker === null) host.removeAttribute('data-ag-cs-caret-host')
    else if (marker !== undefined) this.setAttr(host, 'data-ag-cs-caret-host', marker)
    this.hostMarkers.delete(host)
  }

  private restoreEditor(editor: HTMLElement): void {
    const marker = this.editorMarkers.get(editor)
    if (marker === null) editor.removeAttribute('data-ag-cs-smooth-caret')
    else if (marker !== undefined) this.setAttr(editor, 'data-ag-cs-smooth-caret', marker)
    this.editorMarkers.delete(editor)
  }

  private setAttr(element: HTMLElement, name: string, value: string): void {
    if (element.getAttribute(name) !== value) element.setAttribute(name, value)
  }
}
