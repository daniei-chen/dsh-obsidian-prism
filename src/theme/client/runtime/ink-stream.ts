// SPDX-License-Identifier: GPL-3.0-only
/**
 * 5-step CSS Highlights ink streaming choreography (`ag-stream-f0..f4`).
 * Coalesces rapid streaming token ranges within 64ms on the same TextNode,
 * caps active ranges at `MAX_FADE_RANGES = 48`, steps through 5 buckets of
 * 60ms (300ms total), and falls back cleanly to `.ag-cs-stream-chunk` when
 * `CSS.highlights` is unavailable.
 */

import { createPrismDomObserver, type PrismDomSubscribe, type PrismDomSubscription } from './dom-observation.ts'
import { NATIVE_ASSISTANT_PROSE } from './mutation-scope.ts'

// RMvdesi / Obsidian Prism beta.10 stream lifetime adapted for native prose, 2026-12-12.
const STREAM_SELECTOR = `[data-assistant-markdown][data-streaming="true"], ${NATIVE_ASSISTANT_PROSE}[data-streaming="true"]`
const EXCLUDED_SELECTOR = 'pre, code, .md-code-block, script, style, button, input, textarea, select, svg, [role="button"], [contenteditable], [data-composer-card], [data-reasoning-content], [data-variant="think"], [data-turn-process-hidden="true"], [hidden], [aria-hidden="true"], [data-conversation-content][data-content-phase]:not([data-content-phase="active"]), .ag-prism-thought-overlay'
const FALLBACK_CLASS = 'ag-cs-stream-chunk'
const hasVisibleInk = (raw: string): boolean => /[^\x00-\x20\u00a0\u200b\ufeff]/u.test(raw)

/** Ordered CSS Custom Highlight names for the 5-step ink fade. */
export const INK_HIGHLIGHT_NAMES = [
  'ag-stream-f0',
  'ag-stream-f1',
  'ag-stream-f2',
  'ag-stream-f3',
  'ag-stream-f4',
] as const

/** Batch observation window in milliseconds. */
export const STREAM_BATCH_MS = 52
/** Total ink fade duration in milliseconds (5 buckets x 60ms). */
export const STREAM_FADE_MS = 300
/** Duration of each highlight bucket step in milliseconds. */
export const STREAM_FADE_STEP_MS = 60
/** Maximum simultaneous active highlight ranges before dropping oldest. */
export const MAX_FADE_RANGES = 48
/** Coalescing window in milliseconds for contiguous ranges on the same TextNode. */
export const COALESCE_WINDOW_MS = 64

interface FadeItem {
  node: Text
  start: number
  end: number
  range: Range
  bucket: number
  createdAt: number
}

interface HighlightLike {
  add: (range: Range) => void
  delete: (range: Range) => void
}

interface HighlightRegistryLike {
  get?: (name: string) => HighlightLike | undefined
  set: (name: string, hl: HighlightLike) => void
}

/** Controller managing 5-step ink streaming highlights and block fallback animations. */
export class InkStreamController {
  private readonly items: FadeItem[] = []
  private textLengths = new WeakMap<Text, number>()
  private animatedBlocks = new WeakSet<Element>()
  private readonly fallbackTimers = new Map<Element, ReturnType<typeof setTimeout>>()
  private buckets: HighlightLike[] | null = null
  private domSubscription: PrismDomSubscription | null = null
  private batchTimer: ReturnType<typeof setTimeout> | null = null
  private fadeTimer: ReturnType<typeof setTimeout> | null = null
  private fadeRaf = 0
  private nextFadeDueAt = 0
  private pendingTargets = new Set<Node>()
  private enabled = true
  private destroyed = false
  private observedRoot: Element | null = null

  /**
   * @param doc - Document instance (defaults to global `document` if present).
   * @param observeDom - Shared owner subscription; standalone instances observe locally.
   */
  /* v8 ignore next -- SSR default document guard */
  constructor(
    private readonly doc: Document | undefined = typeof document === 'undefined' ? undefined : document,
    private readonly observeDom?: PrismDomSubscribe,
  ) {}

  /**
   * Enable or disable ink streaming; disabling clears all active highlight buckets.
   * @param nextEnabled - Whether ink streaming should be active.
   */
  setEnabled(nextEnabled: boolean): void {
    if (nextEnabled && !this.enabled && this.observedRoot !== null) this.snapshotText(this.observedRoot)
    this.enabled = nextEnabled
    if (!nextEnabled) {
      this.clearPending()
      this.clearFade()
      this.clearFallbacks()
    }
  }

  /**
   * Attach a MutationObserver to stream newly appended or updated assistant text.
   * @param root - Container element to observe (defaults to `document.body`).
   */
  attach(root?: Element): void {
    /* v8 ignore next -- destroyed/SSR guard */
    if (this.destroyed || this.doc === undefined) return
    const target = root ?? this.doc.body
    if (this.observeDom === undefined && typeof MutationObserver === 'undefined') return
    this.detach()
    this.observedRoot = target
    this.snapshotText(target)
    const subscribe = this.observeDom ?? createPrismDomObserver(this.doc).subscribe
    this.domSubscription = subscribe([{ target, options: { childList: true, subtree: true, characterData: true } }], (records) => {
      /* v8 ignore next -- observer disconnects on destroy; disabled returns early */
      if (!this.enabled || this.destroyed) return
      for (const rec of records) {
        if (rec.type === 'characterData') {
          this.pendingTargets.add(rec.target)
        } else {
          for (const added of rec.addedNodes) {
            this.pendingTargets.add(added)
          }
        }
      }
      /* v8 ignore next -- coalesces multiple mutations within STREAM_BATCH_MS */
      if (this.pendingTargets.size > 0 && this.batchTimer === null) {
        this.batchTimer = setTimeout(() => {
          this.batchTimer = null
          this.flushPending()
        }, STREAM_BATCH_MS)
      }
    })
  }

  /** Detach the MutationObserver without destroying the controller. */
  detach(): void {
    this.domSubscription?.unsubscribe()
    this.domSubscription = null
    this.observedRoot = null
    this.clearPending()
    this.clearFade()
    this.clearFallbacks()
  }

  private clearPending(): void {
    if (this.batchTimer !== null) {
      clearTimeout(this.batchTimer)
      this.batchTimer = null
    }
    this.pendingTargets.clear()
    this.textLengths = new WeakMap()
  }

  // beta.10 snapshots the last 24 prose text nodes when attaching a stream root.
  // Keep this local: the shared observer intentionally does not retain oldValue.
  private snapshotText(root: Element): void {
    const streams = root.closest(STREAM_SELECTOR) !== null ? [root] : root.querySelectorAll(STREAM_SELECTOR)
    for (const stream of streams) {
      let remaining = 24
      const visit = (node: Node): void => {
        if (remaining === 0) return
        if (node.nodeType === 3) {
          this.textLengths.set(node as Text, (node as Text).length)
          remaining -= 1
        } else {
          for (let child = node.lastChild; child !== null && remaining > 0; child = child.previousSibling) visit(child)
        }
      }
      visit(stream)
    }
  }

  private clearFallbacks(): void {
    for (const [element, timer] of this.fallbackTimers) {
      clearTimeout(timer)
      element.classList.remove(FALLBACK_CLASS)
    }
    this.fallbackTimers.clear()
    this.animatedBlocks = new WeakSet()
  }

  /**
   * Enqueue a newly streamed text range `[startOffset, endOffset)` on `textNode`
   * into bucket `ag-stream-f0`, coalescing contiguous ranges within 64ms.
   * @param textNode - Target Text node.
   * @param startOffset - Inclusive start character offset.
   * @param endOffset - Exclusive end character offset.
   * @param now - Monotonic timestamp in ms.
   * @returns `true` if `CSS.highlights` accepted the range, `false` to use CSS fallback.
   */
  enqueueFadeRange(
    textNode: Text,
    startOffset: number,
    endOffset: number,
    now = this.now(),
  ): boolean {
    if (!this.enabled || this.destroyed || this.doc === undefined || this.doc.hidden) return false
    if (endOffset <= startOffset) return false
    const buckets = this.getBuckets()
    if (buckets === null) return false

    const raw = textNode.data
    if (endOffset > raw.length || !hasVisibleInk(raw.slice(startOffset, endOffset))) return false

    const prev = this.items.length > 0 ? this.items[this.items.length - 1] : undefined
    if (
      prev !== undefined
      && prev.node === textNode
      && prev.end === startOffset
      && now - prev.createdAt <= COALESCE_WINDOW_MS
    ) {
      try {
        prev.range.setEnd(textNode, endOffset)
        prev.end = endOffset
        return true
      } catch {
        // Fall through to allocate a fresh Range.
      }
    }

    if (this.items.length >= MAX_FADE_RANGES) {
      const oldest = this.items.shift()
      /* v8 ignore next -- shift() always returns an item when length >= MAX_FADE_RANGES */
      if (oldest !== undefined) this.dropItem(oldest)
    }

    try {
      const range = this.doc.createRange()
      range.setStart(textNode, startOffset)
      range.setEnd(textNode, endOffset)
      const firstBucket = buckets[0]
      /* v8 ignore next -- buckets always has 5 elements */
      if (firstBucket === undefined) return false
      firstBucket.add(range)
      this.items.push({
        node: textNode,
        start: startOffset,
        end: endOffset,
        range,
        bucket: 0,
        createdAt: now,
      })
      const due = now + STREAM_FADE_STEP_MS
      if (this.nextFadeDueAt === 0 || due < this.nextFadeDueAt) {
        this.nextFadeDueAt = due
        this.clearFadeTimer()
      }
      this.scheduleStep(now, false)
      return true
    } catch {
      return false
    }
  }

  /**
   * Advance active ranges across the 5 buckets (60ms each) and retire ranges
   * older than 300ms or disconnected from the DOM.
   * @param now - Current monotonic timestamp in ms.
   */
  stepFade(now = this.now()): void {
    this.clearFadeTimer()
    this.fadeRaf = 0
    if (this.destroyed || !this.enabled || this.items.length === 0 || this.doc?.hidden === true) {
      this.clearFade()
      return
    }
    if (this.nextFadeDueAt > 0 && now < this.nextFadeDueAt - 1) {
      this.scheduleStep(now, true)
      return
    }
    const buckets = this.getBuckets()
    /* v8 ignore next 4 -- buckets checked during enqueueFadeRange */
    if (buckets === null) {
      this.clearFade()
      return
    }

    let writeIdx = 0
    let earliestDue = Infinity
    for (let i = 0; i < this.items.length; i += 1) {
      const item = this.items[i]
      /* v8 ignore next -- dense array loop */
      if (item === undefined) continue
      const age = Math.max(0, now - item.createdAt)
      if (!item.node.isConnected || item.node.data.length < item.end || age >= STREAM_FADE_MS) {
        this.dropItem(item)
        continue
      }
      const nextBucket = Math.min(4, Math.floor(age / STREAM_FADE_STEP_MS))
      /* v8 ignore next -- step interval always advances at least 1 bucket unless early */
      if (item.bucket !== nextBucket) {
        this.dropItem(item)
        const targetBucket = buckets[nextBucket]
        /* v8 ignore next -- nextBucket is clamped to 0..4 */
        if (targetBucket === undefined) continue
        try {
          targetBucket.add(item.range)
          item.bucket = nextBucket
        } catch {
          continue
        }
      }
      const due = item.createdAt + (item.bucket + 1) * STREAM_FADE_STEP_MS
      if (due < earliestDue) earliestDue = due
      this.items[writeIdx] = item
      writeIdx += 1
    }
    this.items.length = writeIdx

    if (writeIdx > 0) {
      /* v8 ignore next -- earliestDue is always finite when writeIdx > 0 */
      this.nextFadeDueAt = Number.isFinite(earliestDue) ? earliestDue : 0
      this.scheduleStep(now, false)
    } else {
      this.clearFade()
    }
  }

  /**
   * Return the number of currently tracked fade ranges (useful for diagnostics/tests).
   * @returns Active fade range count.
   */
  activeCount(): number {
    return this.items.length
  }

  /**
   * Process a batch of mutated nodes inside streaming assistant markdown containers.
   * @param nodes - Iterable of mutated nodes.
   */
  processNodes(nodes: Iterable<Node>): void {
    if (!this.enabled || this.destroyed || this.doc === undefined || this.doc.hidden) return
    const now = this.now()
    let newBlocks = 0
    const processText = (text: Text): void => {
      const parent = text.parentElement
      if (parent === null || parent.closest(STREAM_SELECTOR) === null || parent.closest(EXCLUDED_SELECTOR) !== null) return
      if (this.processTextNode(text, parent, now, newBlocks < 4)) newBlocks += 1
    }
    for (const node of nodes) {
      if (!node.isConnected) continue
      if (node.nodeType === 3) {
        processText(node as Text)
      /* v8 ignore next -- only Element (1) or Text (3) inside streaming containers */
      } else if (node.nodeType === 1) {
        const element = node as Element
        if (element.closest(EXCLUDED_SELECTOR) !== null) continue
        const roots = element.closest(STREAM_SELECTOR) !== null ? [element] : element.querySelectorAll(STREAM_SELECTOR)
        for (const root of roots) {
          const walker = this.doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */)
          let cur = walker.nextNode()
          while (cur !== null) {
            processText(cur as Text)
            cur = walker.nextNode()
          }
        }
      }
    }
  }

  /** Tear down observers, timers, and highlight buckets cleanly. */
  destroy(): void {
    this.destroyed = true
    this.detach()
    this.clearFade()
  }

  private processTextNode(textNode: Text, container: Element, now: number, allowFallback: boolean): boolean {
    const prevLen = this.textLengths.get(textNode) ?? 0
    const nextLen = textNode.data.length
    this.textLengths.set(textNode, nextLen)
    /* v8 ignore next -- handles shrinking text during reconciliation */
    if (nextLen <= prevLen || !hasVisibleInk(textNode.data.slice(prevLen, nextLen))) return false

    const applied = this.enqueueFadeRange(textNode, prevLen, nextLen, now)
    if (!applied && allowFallback && !this.animatedBlocks.has(container) && !container.classList.contains(FALLBACK_CLASS)) {
      this.animatedBlocks.add(container)
      container.classList.add(FALLBACK_CLASS)
      this.fallbackTimers.set(container, setTimeout(() => {
        this.fallbackTimers.delete(container)
        container.classList.remove(FALLBACK_CLASS)
      }, 310))
      return true
    }
    return false
  }

  private flushPending(): void {
    /* v8 ignore next -- timer only armed when pendingTargets is non-empty */
    if (this.pendingTargets.size === 0) return
    const batch = [...this.pendingTargets]
    this.pendingTargets.clear()
    this.processNodes(batch)
  }

  private getBuckets(): HighlightLike[] | null {
    const g = globalThis as unknown as {
      CSS?: { highlights?: HighlightRegistryLike }
      Highlight?: new () => HighlightLike
    }
    const registry = g.CSS?.highlights
    const HighlightCtor = g.Highlight
    if (registry === undefined || typeof registry.set !== 'function' || typeof HighlightCtor !== 'function') {
      return null
    }
    if (this.buckets === null) {
      this.buckets = INK_HIGHLIGHT_NAMES.map((name) => {
        const existing = registry.get?.(name)
        const hl = existing ?? new HighlightCtor()
        registry.set(name, hl)
        return hl
      })
    } else {
      for (let i = 0; i < INK_HIGHLIGHT_NAMES.length; i += 1) {
        const name = INK_HIGHLIGHT_NAMES[i]
        const bucket = this.buckets[i]
        /* v8 ignore next -- fixed 5-element tuple invariant */
        if (name === undefined || bucket === undefined) continue
        const cur = registry.get?.(name)
        if (cur !== undefined && cur !== bucket) {
          this.buckets[i] = cur
        } else if (cur === undefined) {
          registry.set(name, bucket)
        }
      }
    }
    return this.buckets
  }

  private dropItem(item: FadeItem): void {
    /* v8 ignore next -- dropItem only runs after buckets initialized */
    if (this.buckets !== null && item.bucket >= 0 && item.bucket < 5) {
      try {
        this.buckets[item.bucket]?.delete(item.range)
      } catch {
        // Ignore stale range removal failures.
      }
    }
    item.bucket = -1
  }

  private clearFadeTimer(): void {
    if (this.fadeTimer !== null) {
      clearTimeout(this.fadeTimer)
      this.fadeTimer = null
    }
  }

  private clearFade(): void {
    this.clearFadeTimer()
    /* v8 ignore next -- SSR cancelAnimationFrame guard */
    if (this.fadeRaf !== 0 && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.fadeRaf)
    }
    this.fadeRaf = 0
    this.nextFadeDueAt = 0
    for (const item of this.items) {
      this.dropItem(item)
    }
    this.items.length = 0
  }

  private scheduleStep(now: number, useTimer: boolean): void {
    if (this.fadeRaf !== 0) return
    const delay = Math.max(0, this.nextFadeDueAt - now)
    if (useTimer && delay > 18) {
      this.fadeTimer = setTimeout(() => {
        this.fadeTimer = null
        /* v8 ignore next -- destroyed/disabled/empty clearFadeTimer(); only doc.hidden flips asynchronously */
        if (this.destroyed || !this.enabled || this.items.length === 0 || this.doc?.hidden === true) {
          this.clearFade()
          return
        }
        this.requestStepFrame()
      }, Math.max(8, Math.round(delay - 6)))
      return
    }
    this.clearFadeTimer()
    this.requestStepFrame()
  }

  private requestStepFrame(): void {
    if (typeof requestAnimationFrame === 'function') {
      this.fadeRaf = requestAnimationFrame((ts) => {
        this.stepFade(ts)
      })
    } else {
      this.fadeTimer = setTimeout(() => {
        this.fadeTimer = null
        this.stepFade()
      }, STREAM_FADE_STEP_MS)
    }
  }

  private now(): number {
    /* v8 ignore next 3 -- non-browser Date.now fallback */
    return typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now()
  }
}
