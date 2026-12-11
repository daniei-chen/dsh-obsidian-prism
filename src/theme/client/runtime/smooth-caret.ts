import type { PrismDomObservation } from './dom-observation.ts'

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
}

const EDITOR_SELECTOR = '[data-composer-card] textarea, [data-composer-card] [contenteditable="true"]'

/** FastDOM smooth typing caret controller for composer editors. */
export class SmoothCaretController {
  private readonly caretNodes = new WeakMap<HTMLElement, HTMLDivElement>()
  private readonly prevTransforms = new WeakMap<HTMLElement, string>()
  private typingTimer: ReturnType<typeof setTimeout> | null = null
  private rafId = 0
  private pendingTyping = false
  private readonly batchKey = Symbol('smooth caret')
  private cancelMeasure: (() => void) | undefined
  private cancelMutate: (() => void) | undefined
  private enabled = true
  private destroyed = false
  private composingEditor: HTMLElement | undefined
  private resizeTarget: HTMLElement | undefined
  private resizeObserver: ResizeObserver | undefined

  private readonly onInput = (event: Event): void => {
    if (this.composingEditor !== event.target) this.schedule(true)
  }

  private readonly onSelectOrFocus = (): void => {
    this.schedule(false)
  }

  private readonly onCompositionStart = (event: Event): void => {
    if (!(event.target instanceof HTMLElement) || !event.target.matches(EDITOR_SELECTOR)) return
    this.composingEditor = event.target
    this.pendingTyping = false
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
    private readonly batch?: Pick<PrismDomObservation, 'measure' | 'mutate'>,
  ) {}

  /**
   * Enable or disable the smooth caret; disabling cleans up all caret DOM nodes.
   * @param nextEnabled - Whether smooth caret is active.
   */
  setEnabled(nextEnabled: boolean): void {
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
    if (this.destroyed || this.doc === undefined) return
    this.doc.addEventListener('input', this.onInput, true)
    this.doc.addEventListener('selectionchange', this.onSelectOrFocus, true)
    this.doc.addEventListener('focusin', this.onSelectOrFocus, true)
    this.doc.addEventListener('focusout', this.onCompositionOrFocusEnd, true)
    this.doc.addEventListener('compositionstart', this.onCompositionStart, true)
    this.doc.addEventListener('compositionend', this.onCompositionOrFocusEnd, true)
    this.doc.addEventListener('scroll', this.onSelectOrFocus, true)
    this.doc.defaultView?.addEventListener('resize', this.onSelectOrFocus)
    this.doc.defaultView?.addEventListener('ag-prism-composer-geom-dirty', this.onSelectOrFocus)
  }

  /** Detach event listeners and remove all rendered smooth caret nodes. */
  destroy(): void {
    this.destroyed = true
    /* v8 ignore next -- SSR guard */
    if (this.doc !== undefined) {
      this.doc.removeEventListener('input', this.onInput, true)
      this.doc.removeEventListener('selectionchange', this.onSelectOrFocus, true)
      this.doc.removeEventListener('focusin', this.onSelectOrFocus, true)
      this.doc.removeEventListener('focusout', this.onCompositionOrFocusEnd, true)
      this.doc.removeEventListener('compositionstart', this.onCompositionStart, true)
      this.doc.removeEventListener('compositionend', this.onCompositionOrFocusEnd, true)
      this.doc.removeEventListener('scroll', this.onSelectOrFocus, true)
      this.doc.defaultView?.removeEventListener('resize', this.onSelectOrFocus)
      this.doc.defaultView?.removeEventListener('ag-prism-composer-geom-dirty', this.onSelectOrFocus)
    }
    this.composingEditor = undefined
    this.watchEditorSize(undefined)
    this.cancelPendingPaint()
    this.clearDom()
  }

  private cancelPendingPaint(): void {
    this.cancelMeasure?.(); this.cancelMeasure = undefined
    this.cancelMutate?.(); this.cancelMutate = undefined
    if (this.typingTimer !== null) {
      clearTimeout(this.typingTimer)
      this.typingTimer = null
    }
    if (this.rafId !== 0 && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId)
      this.rafId = 0
    }
    this.pendingTyping = false
  }

  private watchEditorSize(host: HTMLElement | undefined): void {
    if (host === this.resizeTarget) return
    this.resizeObserver?.disconnect()
    this.resizeTarget = host
    if (host === undefined || typeof ResizeObserver !== 'function') {
      this.resizeObserver = undefined
      return
    }
    this.resizeObserver ??= new ResizeObserver(this.onSelectOrFocus)
    this.resizeObserver.observe(host)
  }

  /**
   * Schedule a FastDOM measure-then-mutate pass.
   * @param isTyping - Whether triggered by typing input (pauses blink for 420ms).
   */
  schedule(isTyping = false): void {
    /* v8 ignore next -- destroyed/disabled/SSR guard */
    const doc = this.doc
    if (this.destroyed || !this.enabled || doc === undefined) return
    if (isTyping) this.pendingTyping = true
    const batch = this.batch
    if (batch) {
      if (this.cancelMeasure) return
      this.cancelMeasure = batch.measure(this.batchKey, () => {
        this.cancelMeasure = undefined
        const measurements = this.measureAll(doc)
        const typing = this.pendingTyping
        this.pendingTyping = false
        this.cancelMutate = batch.mutate(this.batchKey, () => {
          this.cancelMutate = undefined
          this.watchEditorSize(measurements.find(measurement => measurement.focused)?.host)
          this.applyAll(measurements, typing, doc)
        })
      })
      return
    }
    if (this.rafId !== 0) return
    if (typeof requestAnimationFrame === 'function') {
      this.rafId = requestAnimationFrame(() => {
        this.rafId = 0
        this.syncNow(this.pendingTyping)
        this.pendingTyping = false
      })
    } else {
      this.syncNow(this.pendingTyping)
      this.pendingTyping = false
    }
  }

  /**
   * Synchronously execute Phase A (measure) then Phase B (mutate) for all composer editors.
   * @param isTyping - Whether to mark typing state.
   */
  syncNow(isTyping = false): void {
    /* v8 ignore next -- destroyed/disabled/SSR guard */
    if (this.destroyed || !this.enabled || this.doc === undefined) return
    const measurements = this.measureAll(this.doc)
    this.watchEditorSize(measurements.find(measurement => measurement.focused)?.host)
    this.applyAll(measurements, isTyping, this.doc)
  }

  private measureAll(doc: Document): CaretMeasurement[] {
    const activeEl = doc.activeElement
    const editors = doc.querySelectorAll<HTMLElement>(EDITOR_SELECTOR)
    const results: CaretMeasurement[] = []
    for (const editor of editors) {
      const host = editor.parentElement
      /* v8 ignore next -- editor always has parent inside [data-composer-card] */
      if (host === null) continue
      const focused = activeEl === editor || (activeEl !== null && editor.contains(activeEl))
      if (!focused || editor === this.composingEditor || editor.matches('textarea:is(:disabled, [readonly])')) {
        results.push({ editor, host, focused: false, box: null, hostLeft: 0, hostTop: 0 })
        continue
      }
      const hostRect = host.getBoundingClientRect()
      const box = this.measureCaretBox(editor, doc)
      results.push({
        editor,
        host,
        focused: true,
        box,
        hostLeft: hostRect.left,
        hostTop: hostRect.top,
      })
    }
    return results
  }

  private measureCaretBox(editor: HTMLElement, doc: Document): CaretBox {
    const scrollContainer = editor.closest('[data-input-scroll]') ?? editor
    const boundsRect = scrollContainer.getBoundingClientRect()
    const cs = typeof getComputedStyle === 'function' ? getComputedStyle(editor) : null
    const padL = Number.parseFloat(cs?.paddingLeft || '16')
    const padT = Number.parseFloat(cs?.paddingTop || '4')
    const fontSize = Number.parseFloat(cs?.fontSize || '14') || 14
    const lineHeight = Number.parseFloat(cs?.lineHeight || '22') || 22

    const checkBounds = (box: CaretBox): CaretBox => {
      /* v8 ignore next -- invisible boxes already returned early */
      if (!box.visible) return box
      if (scrollContainer.scrollHeight > scrollContainer.clientHeight + 2 && boundsRect.height > 0) {
        /* v8 ignore next -- upper-scroll clip fallback */
        if (box.top < boundsRect.top - 4 || box.top + box.height > boundsRect.bottom + 6) {
          return { visible: false, left: 0, top: 0, height: box.height }
        }
      }
      // A collapsed Range after trailing spaces may extend beyond the editor's
      // visible inline area. Keep the 2px stroke inside the input at any DPI.
      if (boundsRect.width > 0) {
        return { ...box, left: Math.max(boundsRect.left, Math.min(box.left, boundsRect.right - 2)) }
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
            if (rect.height > 0) {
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
      const edRect = editor.getBoundingClientRect()
      const before = textarea.value.slice(0, textarea.selectionStart)
      const lines = before.split('\n')
      const lineIdx = Math.max(0, lines.length - 1)
      /* v8 ignore next -- lines[lineIdx] always defined for split('\n') */
      const colChars = (lines[lineIdx] ?? '').length
      return checkBounds({
        visible: true,
        left: edRect.left + padL + colChars * fontSize * 0.55,
        top: edRect.top + padT + lineIdx * lineHeight,
        height: Math.max(16, Math.min(26, lineHeight)),
      })
    }

    const sel = doc.getSelection()
    if (sel !== null && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0)
      if (!range.collapsed) return { visible: false, left: 0, top: 0, height: lineHeight }
      /* v8 ignore next -- DOM Range.getBoundingClientRect fallback in non-mocked environments */
      if (editor.contains(range.startContainer) && typeof range.getBoundingClientRect === 'function') {
        const rect = range.getBoundingClientRect()
        if (rect.height > 0) {
          return checkBounds({ visible: true, left: rect.left, top: rect.top, height: rect.height })
        }
        // Chromium can return an empty collapsed rectangle beside a native
        // reference chip. Measure a neighbouring fragment without inserting
        // marker nodes into the editor or changing the user's live selection.
        const edge = this.measureSelectionEdge(range, cs?.direction === 'rtl')
        if (edge) return checkBounds(edge)
      }
    }

    const edRect = editor.getBoundingClientRect()
    return checkBounds({
      visible: true,
      left: edRect.left + padL,
      top: edRect.top + padT,
      height: Math.max(16, Math.min(26, lineHeight)),
    })
  }

  private measureSelectionEdge(range: Range, rtl: boolean): CaretBox | null {
    if (typeof range.cloneRange !== 'function') return null
    const fragment = range.cloneRange()
    const node = range.startContainer
    const offset = range.startOffset
    const after = offset > 0
    let elementRects: DOMRect[] | undefined
    if (node.nodeType === 3) {
      const length = node.textContent?.length ?? 0
      if (length === 0) return null
      fragment.setStart(node, after ? offset - 1 : 0)
      fragment.setEnd(node, after ? offset : 1)
    } else {
      const adjacent = node.childNodes[after ? offset - 1 : offset]
      if (!adjacent) return null
      fragment.selectNode(adjacent)
      // Range rects include descendants after an inline atom's own box. The
      // insertion point belongs outside its padding, not at its final glyph.
      if (adjacent.nodeType === 1) elementRects = Array.from((adjacent as Element).getClientRects()).filter(rect => rect.height > 0)
    }
    if (typeof fragment.getClientRects !== 'function') return null
    const rects = elementRects?.length ? elementRects : Array.from(fragment.getClientRects()).filter(rect => rect.height > 0)
    const rect = after ? rects.at(-1) : rects[0]
    if (!rect) return null
    return { visible: true, left: after !== rtl ? rect.right : rect.left, top: rect.top, height: Math.min(28, rect.height) }
  }

  private applyAll(measurements: readonly CaretMeasurement[], isTyping: boolean, doc: Document): void {
    /* v8 ignore next -- SSR window fallback */
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
    for (const m of measurements) {
      if (!m.focused || m.box === null || !m.box.visible) {
        m.editor.removeAttribute('data-ag-cs-smooth-caret')
        const caret = this.caretNodes.get(m.host)
        if (caret !== undefined) {
          caret.setAttribute('data-ag-cs-caret-visible', '0')
        }
        continue
      }

      const caret = this.ensureCaretNode(m.host, doc)
      const relX = snapDevicePx(m.box.left - m.hostLeft, dpr)
      const relY = snapDevicePx(m.box.top - m.hostTop, dpr)
      const height = Math.max(14, Math.round(m.box.height))
      const transform = `translate3d(${relX}px, ${relY}px, 0)`

      if (m.editor.getAttribute('data-ag-cs-smooth-caret') !== '1') {
        m.editor.setAttribute('data-ag-cs-smooth-caret', '1')
      }
      if (this.prevTransforms.get(caret) !== transform) {
        caret.style.transform = transform
        this.prevTransforms.set(caret, transform)
      }
      caret.style.height = `${height}px`
      caret.setAttribute('data-ag-cs-caret-visible', '1')

      if (isTyping) {
        caret.setAttribute('data-ag-cs-caret-typing', '1')
        if (this.typingTimer !== null) clearTimeout(this.typingTimer)
        this.typingTimer = setTimeout(() => {
          this.typingTimer = null
          caret.removeAttribute('data-ag-cs-caret-typing')
        }, 420)
      }
    }
  }

  private ensureCaretNode(host: HTMLElement, doc: Document): HTMLDivElement {
    let caret = this.caretNodes.get(host)
    if (caret !== undefined && caret.isConnected) return caret
    caret = doc.createElement('div')
    caret.className = 'ag-cs-smooth-caret'
    caret.setAttribute('aria-hidden', 'true')
    caret.setAttribute('data-ag-cs-caret-visible', '0')
    host.setAttribute('data-ag-cs-caret-host', '1')
    host.appendChild(caret)
    this.caretNodes.set(host, caret)
    return caret
  }

  private clearDom(): void {
    /* v8 ignore next -- SSR guard */
    if (this.doc === undefined) return
    for (const node of this.doc.querySelectorAll('.ag-cs-smooth-caret')) {
      node.remove()
    }
    for (const node of this.doc.querySelectorAll('[data-ag-cs-smooth-caret]')) {
      node.removeAttribute('data-ag-cs-smooth-caret')
    }
    for (const node of this.doc.querySelectorAll('[data-ag-cs-caret-host]')) {
      node.removeAttribute('data-ag-cs-caret-host')
    }
  }
}
