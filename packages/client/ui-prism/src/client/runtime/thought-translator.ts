/**
 * Feature #20 — Chain-of-Thought, Tool Summary & Session Title Translator Controller.
 * Zero DOM/observer/network footprint when `mode === 'off'`.
 * Enforces concurrency=3 viewport-first queue, `file://` pill preservation,
 * immersive/bilingual views, fallback badge + retry, and lossless title restore.
 */

import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import type {
  PrismThoughtTranslate,
  PrismThoughtTrigger,
  PrismThoughtView,
} from '../../shared/schema.ts'
import { callPrismApi } from './prism-api.ts'

/** Configuration options for {@link ThoughtTranslatorController}. */
export interface ThoughtTranslatorConfig {
  mode: PrismThoughtTranslate
  trigger: PrismThoughtTrigger
  view: PrismThoughtView
  translateToolSummaries: boolean
  translateTitles: boolean
  localeCode: PrismLocaleCode
  onOpenOmni?: ((target: string) => void) | undefined
  doc?: Document | undefined
  win?: Window | undefined
}

interface ThoughtRpcTranslateResult {
  ok?: boolean
  translatedText: string
  engine?: string
  fallbackUsed?: boolean
  fallbackReason?: string
  error?: string
}

interface QueueJob {
  key: string
  text: string
  kind: 'thought' | 'toolSummary' | 'title'
  priority: number
  run: () => Promise<void>
}

const THOUGHT_SELECTOR = '[data-variant="think"], [data-testid="reasoning-row"], [data-reasoning-content]'
const TOOL_SUMMARY_SELECTOR = '[data-variant]:not([data-variant="think"]) [data-testid="tool-summary"], [data-variant]:not([data-variant="think"]) button[class*="fileLink"], [data-variant]:not([data-variant="think"]) [class*="summary"]'

const FILE_PILL_RE = /file:\/\/\/[^\s<>"'`)\]]+/g
const MAX_CONCURRENCY = 3

/** Controller translating reasoning thoughts, tool summaries, and session titles. */
export class ThoughtTranslatorController {
  private mode: PrismThoughtTranslate = 'off'
  private trigger: PrismThoughtTrigger = 'preload'
  private view: PrismThoughtView = 'immersive'
  private translateToolSummaries = false
  private translateTitles = false
  private localeCode: PrismLocaleCode = 'en'
  private onOpenOmni?: ((target: string) => void) | undefined
  private readonly doc: Document
  private readonly win: Window
  private attached = false
  private observer: MutationObserver | null = null
  private scanTimer: number | null = null
  private inFlight = 0
  private readonly queue: QueueJob[] = []
  private readonly queuedKeys = new Set<string>()
  private readonly cache = new Map<string, ThoughtRpcTranslateResult>()
  private readonly thoughtBodies = new WeakMap<Element, string>()
  private readonly originalLabels = new Map<HTMLElement, string>()

  private readonly onClickExpand = (): void => {
    /* v8 ignore next -- listener bound only when mode !== off */
    if (this.mode === 'off') return
    this.scheduleScan()
  }

  constructor(config: ThoughtTranslatorConfig) {
    this.doc = config.doc ?? document
    this.win = config.win ?? window
    this.onOpenOmni = config.onOpenOmni
    this.configure(config)
  }

  /**
   * Apply translation settings and attach, rescan, or destroy accordingly.
   * @param config - Partial configuration update.
   */
  configure(config: Partial<ThoughtTranslatorConfig>): void {
    const prevMode = this.mode
    if (config.mode) this.mode = config.mode
    if (config.trigger) this.trigger = config.trigger
    if (config.view) this.view = config.view
    if (typeof config.translateToolSummaries === 'boolean') {
      this.translateToolSummaries = config.translateToolSummaries
    }
    if (typeof config.translateTitles === 'boolean') {
      this.translateTitles = config.translateTitles
    }
    if (config.localeCode) this.localeCode = config.localeCode
    if (config.onOpenOmni) this.onOpenOmni = config.onOpenOmni

    if (this.mode === 'off') {
      this.destroy()
      return
    }

    if (prevMode !== this.mode) {
      this.cache.clear()
    }
    this.attach()
    if (!this.translateToolSummaries) this.restoreLabelsByKind('toolSummary')
    if (!this.translateTitles) this.restoreLabelsByKind('title')
    this.syncViewAttribute()
    this.scheduleScan()
  }

  /** Attach click and mutation observers for reasoning/label translation. */
  attach(): void {
    if (this.mode === 'off' || this.attached) return
    this.doc.addEventListener('click', this.onClickExpand, true)
    this.observer = new MutationObserver(() => { this.scheduleScan() })
    this.observer.observe(this.doc.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['data-state', 'aria-expanded', 'data-open'],
    })
    this.attached = true
    this.scanNow()
  }

  /** Cancel pending translations, restore original DOM nodes, and detach observers. */
  destroy(): void {
    if (this.scanTimer !== null) {
      this.win.clearTimeout(this.scanTimer)
      this.scanTimer = null
    }
    if (this.observer) {
      this.observer.disconnect()
      this.observer = null
    }
    this.queue.length = 0
    this.queuedKeys.clear()
    this.restoreAllRenderedDom()
    if (!this.attached) return
    this.doc.removeEventListener('click', this.onClickExpand, true)
    this.attached = false
  }

  /** Synchronize `data-ag-prism-thought-view` attribute on the document root. */
  syncViewAttribute(): void {
    const root = this.doc.documentElement
    if (this.mode === 'off') {
      root.removeAttribute('data-ag-prism-thought-view')
    } else {
      root.setAttribute('data-ag-prism-thought-view', this.view)
    }
  }

  /** Clear cached translations, restore rendered overlays, and re-scan if enabled. */
  clearClientCache(): void {
    this.cache.clear()
    this.restoreAllRenderedDom()
    if (this.mode !== 'off') {
      this.scanNow()
    }
  }

  /** Scan visible thought blocks, tool summaries, and session titles for translation. */
  scanNow(): void {
    if (this.mode === 'off') return
    this.syncViewAttribute()

    const thoughts = Array.from(this.doc.querySelectorAll<HTMLElement>(THOUGHT_SELECTOR))
    for (const block of thoughts) {
      if (block.parentElement?.closest(THOUGHT_SELECTOR) !== null) continue
      const running = block.getAttribute('data-state') === 'running'
      if (running) continue
      if (this.trigger === 'expand' && this.isCollapsedBlock(block)) continue
      const bodyEl = this.findThoughtBody(block)
      if (!bodyEl) {
        continue
      }
      const rawText = this.getSourceText(bodyEl)
      if (!rawText.trim()) continue
      this.thoughtBodies.set(block, rawText)
      this.ensureThoughtTranslated(block, bodyEl, rawText, false)
    }

    if (this.translateToolSummaries) {
      const summaries = Array.from(this.doc.querySelectorAll<HTMLElement>(TOOL_SUMMARY_SELECTOR))
      for (const el of summaries) {
        this.ensureInlineLabelTranslated(el, 'toolSummary')
      }
    } else {
      this.restoreLabelsByKind('toolSummary')
    }

    if (this.translateTitles) {
      for (const el of this.findSessionTitleNodes()) {
        this.ensureInlineLabelTranslated(el, 'title')
      }
    } else {
      this.restoreLabelsByKind('title')
    }
  }

  private isCollapsedBlock(block: HTMLElement): boolean {
    if (block.getAttribute('data-state') === 'collapsed') return true
    if (block.getAttribute('aria-expanded') === 'false') return true
    const disclosure = block.querySelector('[data-disclosure-row]')
    if (disclosure?.getAttribute('aria-expanded') === 'false') return true
    return false
  }

  private findSessionTitleNodes(): HTMLElement[] {
    const out: HTMLElement[] = []
    const rows = Array.from(this.doc.querySelectorAll<HTMLElement>('[data-session-row]'))
    for (const row of rows) {
      const explicit = row.querySelector<HTMLElement>('[data-testid="session-title"], span[class*="title"]')
      if (explicit) {
        out.push(explicit)
        continue
      }
      const fallback = Array.from(row.children).find(
        (el): el is HTMLElement =>
          el.tagName === 'SPAN'
          && !/slot|time|action/i.test(el.className)
          && !el.classList.contains('ag-prism-row-actions'),
      )
      if (fallback) {
        out.push(fallback)
      }
    }
    return out
  }

  private scheduleScan(): void {
    if (this.mode === 'off' || this.scanTimer !== null) return
    this.scanTimer = this.win.setTimeout(() => {
      this.scanTimer = null
      this.scanNow()
    }, 50)
  }

  private findThoughtBody(block: HTMLElement): HTMLElement | null {
    const explicit = block.querySelector<HTMLElement>(
      '[data-reasoning-content], [class*="thinkBody"], [data-testid="reasoning-body"]',
    )
    if (explicit) return explicit
    if (block.matches('[data-reasoning-content]')) return block
    return null
  }

  private getSourceText(bodyEl: HTMLElement): string {
    const existing = bodyEl.getAttribute('data-ag-prism-thought-source')
    if (existing !== null) return existing
    const raw = bodyEl.textContent
    if (raw.trim()) {
      bodyEl.setAttribute('data-ag-prism-thought-source', raw)
    }
    return raw
  }

  private ensureThoughtTranslated(
    block: HTMLElement,
    bodyEl: HTMLElement,
    rawText: string,
    forceRefresh: boolean,
  ): void {
    const cacheKey = `thought::${this.mode}::${this.localeCode}::${rawText}`
    if (!forceRefresh && block.getAttribute('data-ag-prism-thought-rendered') === cacheKey) {
      return
    }
    const cached = forceRefresh ? undefined : this.cache.get(cacheKey)
    if (cached) {
      this.renderThoughtOverlay(block, bodyEl, cacheKey, cached)
      return
    }

    const priority = this.computeViewportPriority(block)
    this.enqueue({
      key: cacheKey,
      text: rawText,
      kind: 'thought',
      priority,
      run: async () => {
        const result = await this.requestTranslation(rawText, 'thought')
        if (this.mode === 'off') return
        this.cache.set(cacheKey, result)
        this.renderThoughtOverlay(block, bodyEl, cacheKey, result)
      },
    })
  }

  private renderThoughtOverlay(
    block: HTMLElement,
    bodyEl: HTMLElement,
    cacheKey: string,
    result: ThoughtRpcTranslateResult,
  ): void {
    bodyEl.setAttribute('data-ag-prism-thought-view', this.view)
    block.setAttribute('data-ag-prism-thought-rendered', cacheKey)

    let container = block.querySelector<HTMLElement>('.ag-prism-thought-translated')
    if (!container) {
      container = this.doc.createElement('div')
      container.className = 'ag-prism-thought-translated'
      container.setAttribute('data-testid', 'prism-thought-translated')
      bodyEl.insertAdjacentElement('afterend', container)
    }
    container.replaceChildren()

    const header = this.doc.createElement('div')
    header.className = 'ag-prism-thought-meta'

    if (result.fallbackUsed || result.engine === 'machine-fallback') {
      const badge = this.doc.createElement('span')
      badge.className = 'ag-prism-thought-badge ag-prism-thought-fallback'
      badge.setAttribute('data-testid', 'prism-thought-fallback-badge')
      badge.textContent = translatePrism(this.localeCode, 'thoughtFallbackBadge')
      header.appendChild(badge)
    }

    const retryBtn = this.doc.createElement('button')
    retryBtn.type = 'button'
    retryBtn.className = 'ag-prism-thought-retry'
    retryBtn.setAttribute('data-testid', 'prism-thought-retry-btn')
    retryBtn.textContent = translatePrism(this.localeCode, 'thoughtRetryBtn')
    retryBtn.addEventListener('click', (ev) => {
      ev.stopPropagation()
      this.cache.delete(cacheKey)
      block.removeAttribute('data-ag-prism-thought-rendered')
      const source = this.getSourceText(bodyEl)
      if (source) {
        this.ensureThoughtTranslated(block, bodyEl, source, true)
      }
    })
    header.appendChild(retryBtn)
    container.appendChild(header)

    const content = this.doc.createElement('div')
    content.className = 'ag-prism-thought-text'
    if (result.error && !result.translatedText) {
      content.textContent = this.getSourceText(bodyEl)
    } else {
      this.appendTextWithFilePills(content, result.translatedText)
    }
    container.appendChild(content)
  }

  private appendTextWithFilePills(host: HTMLElement, text: string): void {
    FILE_PILL_RE.lastIndex = 0
    let cursor = 0
    let m: RegExpExecArray | null
    while ((m = FILE_PILL_RE.exec(text)) !== null) {
      if (m.index > cursor) {
        host.appendChild(this.doc.createTextNode(text.slice(cursor, m.index)))
      }
      const href = m[0]
      const pill = this.doc.createElement('button')
      pill.type = 'button'
      pill.className = 'ag-prism-file-pill'
      pill.setAttribute('data-file-uri', href)
      pill.textContent = href
      pill.addEventListener('click', (ev) => {
        ev.preventDefault()
        ev.stopPropagation()
        if (this.onOpenOmni) {
          this.onOpenOmni(href)
        } else {
          this.win.dispatchEvent(new CustomEvent('dsh:prism:omni-open', { detail: { target: href } }))
        }
      })
      host.appendChild(pill)
      cursor = m.index + href.length
    }
    if (cursor < text.length) {
      host.appendChild(this.doc.createTextNode(text.slice(cursor)))
    }
  }

  private ensureInlineLabelTranslated(
    el: HTMLElement,
    kind: 'toolSummary' | 'title',
  ): void {
    const original = this.originalLabels.get(el) ?? el.textContent.trim()
    if (!original) return
    if (!this.originalLabels.has(el)) {
      this.originalLabels.set(el, original)
      el.setAttribute('data-ag-prism-label-kind', kind)
    }
    const cacheKey = `${kind}::${this.mode}::${this.localeCode}::${original}`
    if (el.getAttribute('data-ag-prism-label-key') === cacheKey) return

    const cached = this.cache.get(cacheKey)
    if (cached && cached.translatedText) {
      el.setAttribute('data-ag-prism-label-key', cacheKey)
      el.textContent = cached.translatedText
      return
    }

    this.enqueue({
      key: cacheKey,
      text: original,
      kind,
      priority: this.computeViewportPriority(el),
      run: async () => {
        const res = await this.requestTranslation(original, kind)
        if (this.mode === 'off') return
        if (kind === 'toolSummary' && !this.translateToolSummaries) return
        if (kind === 'title' && !this.translateTitles) return
        this.cache.set(cacheKey, res)
        if (res.translatedText) {
          el.setAttribute('data-ag-prism-label-key', cacheKey)
          el.textContent = res.translatedText
        }
      },
    })
  }

  private async requestTranslation(
    text: string,
    kind: 'thought' | 'toolSummary' | 'title',
  ): Promise<ThoughtRpcTranslateResult> {
    try {
      const response = await callPrismApi<ThoughtRpcTranslateResult>('/prism-api/thought/rpc', {
        method: 'POST',
        body: {
          action: 'translate',
          text,
          mode: this.mode,
          targetLang: this.localeCode,
          kind,
          isToolSummary: kind === 'toolSummary',
        },
        doc: this.doc,
      })
      return response
    } catch (error) {
      return {
        translatedText: text,
        fallbackUsed: false,
        error: error instanceof Error ? error.message : 'Translation failed',
      }
    }
  }

  private enqueue(job: QueueJob): void {
    if (this.queuedKeys.has(job.key)) return
    this.queuedKeys.add(job.key)
    this.queue.push(job)
    this.queue.sort((a, b) => a.priority - b.priority)
    this.pumpQueue()
  }

  private pumpQueue(): void {
    while (this.inFlight < MAX_CONCURRENCY && this.queue.length > 0 && this.mode !== 'off') {
      const next = this.queue.shift()
      /* v8 ignore next -- queue.length > 0 checked above */
      if (!next) break
      this.inFlight += 1
      void next.run().finally(() => {
        this.inFlight = Math.max(0, this.inFlight - 1)
        this.queuedKeys.delete(next.key)
        this.pumpQueue()
      })
    }
  }

  private computeViewportPriority(el: Element): number {
    const rect = el.getBoundingClientRect()
    const vh = this.win.innerHeight || 800
    const visible = rect.bottom >= 0 && rect.top <= vh
    return visible ? 0 : 10 + Math.abs(rect.top)
  }

  private restoreLabelsByKind(kind: 'toolSummary' | 'title'): void {
    for (const [el, original] of this.originalLabels.entries()) {
      if (el.getAttribute('data-ag-prism-label-kind') === kind) {
        el.textContent = original
        el.removeAttribute('data-ag-prism-label-key')
        el.removeAttribute('data-ag-prism-label-kind')
        this.originalLabels.delete(el)
      }
    }
  }

  private restoreAllRenderedDom(): void {
    this.doc.querySelectorAll('.ag-prism-thought-translated').forEach((n) =>{  n.remove() })
    this.doc.querySelectorAll<HTMLElement>('[data-ag-prism-thought-rendered]').forEach((el) => {
      el.removeAttribute('data-ag-prism-thought-rendered')
    })
    this.doc.querySelectorAll<HTMLElement>('[data-ag-prism-thought-source]').forEach((el) => {
      el.removeAttribute('data-ag-prism-thought-source')
      el.removeAttribute('data-ag-prism-thought-view')
    })
    for (const [el, original] of this.originalLabels.entries()) {
      el.textContent = original
      el.removeAttribute('data-ag-prism-label-key')
      el.removeAttribute('data-ag-prism-label-kind')
    }
    this.originalLabels.clear()
    this.syncViewAttribute()
  }
}
