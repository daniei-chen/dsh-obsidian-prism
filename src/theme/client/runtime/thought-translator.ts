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
import { createPrismDomObserver, type PrismDomSubscribe, type PrismDomSubscription } from './dom-observation.ts'
import { BoundedTextCache } from './text-cache.ts'

/** Configuration options for {@link ThoughtTranslatorController}. */
export interface ThoughtTranslatorConfig {
  mode: PrismThoughtTranslate
  trigger: PrismThoughtTrigger
  view: PrismThoughtView
  translateToolSummaries: boolean
  translateTitles: boolean
  localeCode: PrismLocaleCode
  /** Current file-opening action; omission at construction or explicit undefined on update renders plain text. */
  onOpenOmni?: ((target: string) => void) | undefined
  /** Construction-only owner subscription; omission creates a standalone observation owner. */
  observeDom?: PrismDomSubscribe | undefined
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
  priority: number
  isRelevant: () => boolean
  run: (signal: AbortSignal) => Promise<void>
}

interface TranslationWork {
  queue: QueueJob[]
  queuedKeys: Set<string>
  requests: Set<AbortController>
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
  private readonly observeDom: PrismDomSubscribe
  private observation: PrismDomSubscription | null = null
  private scanTimer: number | null = null
  private work: TranslationWork = { queue: [], queuedKeys: new Set(), requests: new Set() }
  private readonly cache = new BoundedTextCache<ThoughtRpcTranslateResult>(result => JSON.stringify(result).length)
  private readonly thoughtBodies = new WeakMap<Element, string>()
  private readonly originalLabels = new Map<HTMLElement, string>()
  private readonly renderedLabels = new Map<HTMLElement, string>()

  private readonly onClickExpand = (): void => {
    /* v8 ignore next -- listener bound only when mode !== off */
    if (this.mode === 'off') return
    this.scheduleScan()
  }

  constructor(config: ThoughtTranslatorConfig) {
    this.doc = config.doc ?? document
    this.win = config.win ?? window
    this.observeDom = config.observeDom ?? createPrismDomObserver(this.doc).subscribe
    this.onOpenOmni = config.onOpenOmni
    this.configure(config)
  }

  /**
   * Apply settings; output or eligibility changes cancel pending translations.
   * Unchanged settings and view/callback updates preserve current requests.
   * Explicit undefined converts existing file buttons to selectable, nonfocusable text.
   * @param config - Partial configuration update.
   */
  configure(config: Partial<ThoughtTranslatorConfig>): void {
    const prevMode = this.mode
    const prevLocale = this.localeCode
    const prevTrigger = this.trigger
    const prevToolSummaries = this.translateToolSummaries
    const prevTitles = this.translateTitles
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
    const hadOpenAction = this.onOpenOmni !== undefined
    if ('onOpenOmni' in config) this.onOpenOmni = config.onOpenOmni

    if (this.mode === 'off') {
      this.destroy()
      return
    }

    const outputChanged = prevMode !== this.mode || prevLocale !== this.localeCode
    if (outputChanged || prevTrigger !== this.trigger
      || prevToolSummaries !== this.translateToolSummaries || prevTitles !== this.translateTitles) {
      this.cancelPendingTranslations()
    }
    if (outputChanged) {
      this.cache.clear()
      this.restoreAllRenderedDom()
    }
    if (hadOpenAction !== (this.onOpenOmni !== undefined)) this.syncFileActions()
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
    this.observation = this.observeDom([
      { target: this.doc.body, options: {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['data-state', 'aria-expanded', 'data-open'],
      } },
    ], () => { this.scheduleScan() })
    this.attached = true
    this.scanNow()
  }

  /** Disable translation, abort owned HTTP requests, and restore original DOM nodes. */
  destroy(): void {
    this.mode = 'off'
    if (this.scanTimer !== null) {
      this.win.clearTimeout(this.scanTimer)
      this.scanTimer = null
    }
    this.observation?.unsubscribe()
    this.observation = null
    this.cancelPendingTranslations()
    this.cache.clear()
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

  /** Cancel pending writers, clear translations, and re-scan if enabled. */
  clearClientCache(): void {
    this.cancelPendingTranslations()
    this.cache.clear()
    this.restoreAllRenderedDom()
    if (this.mode !== 'off') {
      this.scanNow()
    }
  }

  /** Scan visible thought blocks, tool summaries, and session titles for translation. */
  scanNow(): void {
    if (this.mode === 'off') return
    for (const el of this.originalLabels.keys()) if (!el.isConnected) this.restoreLabel(el)
    this.work.queue = this.work.queue.filter(job => {
      if (job.isRelevant()) return true
      this.work.queuedKeys.delete(job.key)
      return false
    })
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
    const out: HTMLElement[] = [...this.doc.querySelectorAll<HTMLElement>('[data-row-key^="session:"] > span:nth-child(2)')]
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
      '[data-reasoning-content], [class*="thinkBody"], [data-testid="reasoning-body"], [data-markdown-variant="compact"]',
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
    const work = this.work
    this.enqueue({
      key: cacheKey,
      priority,
      isRelevant: () => block.isConnected && bodyEl.isConnected,
      run: async (signal) => {
        const result = await this.requestTranslation(rawText, 'thought', signal)
        if (!result || signal.aborted || this.work !== work) return
        this.cache.set(cacheKey, result)
        if (bodyEl.isConnected && block.isConnected) {
          this.renderThoughtOverlay(block, bodyEl, cacheKey, result)
        }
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
      host.appendChild(this.createFileToken(href))
      cursor = m.index + href.length
    }
    if (cursor < text.length) {
      host.appendChild(this.doc.createTextNode(text.slice(cursor)))
    }
  }

  private createFileToken(href: string): HTMLElement {
    const token = this.doc.createElement(this.onOpenOmni === undefined ? 'span' : 'button')
    token.setAttribute('data-file-uri', href)
    token.textContent = href
    if (this.onOpenOmni !== undefined) {
      token.setAttribute('type', 'button')
      token.className = 'ag-prism-file-pill'
      token.addEventListener('click', (ev) => {
        ev.preventDefault()
        ev.stopPropagation()
        if (this.mode !== 'off' && this.doc.contains(token) && token.closest('.ag-prism-thought-translated')) {
          this.onOpenOmni?.(href)
        }
      })
    }
    return token
  }

  private syncFileActions(): void {
    for (const token of this.doc.querySelectorAll<HTMLElement>('.ag-prism-thought-translated [data-file-uri]')) {
      if ((token.tagName === 'BUTTON') === (this.onOpenOmni !== undefined)) continue
      const href = token.getAttribute('data-file-uri')
      if (href !== null) token.replaceWith(this.createFileToken(href))
    }
  }

  private ensureInlineLabelTranslated(
    el: HTMLElement,
    kind: 'toolSummary' | 'title',
  ): void {
    const current = el.textContent.trim()
    const previous = this.originalLabels.get(el)
    const original = previous !== undefined && (current === previous || current === this.renderedLabels.get(el)) ? previous : current
    if (!original) return
    if (previous !== original) {
      this.originalLabels.set(el, original)
      this.renderedLabels.delete(el)
      el.removeAttribute('data-ag-prism-label-key')
      el.setAttribute('data-ag-prism-label-kind', kind)
    }
    const cacheKey = `${kind}::${this.mode}::${this.localeCode}::${original}`
    if (el.getAttribute('data-ag-prism-label-key') === cacheKey) return

    const cached = this.cache.get(cacheKey)
    if (cached && cached.translatedText) {
      el.setAttribute('data-ag-prism-label-key', cacheKey)
      el.textContent = cached.translatedText
      this.renderedLabels.set(el, cached.translatedText)
      return
    }

    const work = this.work
    this.enqueue({
      key: cacheKey,
      isRelevant: () => el.isConnected,
      priority: this.computeViewportPriority(el),
      run: async (signal) => {
        const res = await this.requestTranslation(original, kind, signal)
        if (!res || signal.aborted || this.work !== work) return
        if (kind === 'toolSummary' && !this.translateToolSummaries) return
        if (kind === 'title' && !this.translateTitles) return
        this.cache.set(cacheKey, res)
        if (res.translatedText && el.isConnected && this.originalLabels.get(el) === original
          && [original, this.renderedLabels.get(el)].includes(el.textContent.trim())) {
          el.setAttribute('data-ag-prism-label-key', cacheKey)
          el.textContent = res.translatedText
          this.renderedLabels.set(el, res.translatedText)
        }
      },
    })
  }

  private async requestTranslation(
    text: string,
    kind: 'thought' | 'toolSummary' | 'title',
    signal: AbortSignal,
  ): Promise<ThoughtRpcTranslateResult | undefined> {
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
        signal,
        doc: this.doc,
      })
      return response
    } catch (error) {
      if (signal.aborted) return undefined
      return {
        translatedText: text,
        fallbackUsed: false,
        error: error instanceof Error ? error.message : 'Translation failed',
      }
    }
  }

  private enqueue(job: QueueJob): void {
    const work = this.work
    if (this.mode === 'off' || work.queuedKeys.has(job.key)) return
    work.queuedKeys.add(job.key)
    work.queue.push(job)
    work.queue.sort((a, b) => a.priority - b.priority)
    this.pumpQueue(work)
  }

  private cancelPendingTranslations(): void {
    const previous = this.work
    // Retired finalizers retain their own queue, keys, and concurrency accounting.
    this.work = { queue: [], queuedKeys: new Set(), requests: new Set() }
    previous.queue.length = 0
    previous.queuedKeys.clear()
    const requests = [...previous.requests]
    previous.requests.clear()
    for (const request of requests) request.abort()
  }

  private pumpQueue(work: TranslationWork): void {
    while (this.work === work && work.requests.size < MAX_CONCURRENCY
      && work.queue.length > 0 && this.mode !== 'off') {
      const next = work.queue.shift()
      /* v8 ignore next -- queue.length > 0 checked above */
      if (!next) break
      if (!next.isRelevant()) { work.queuedKeys.delete(next.key); continue }
      const request = new AbortController()
      work.requests.add(request)
      void next.run(request.signal).finally(() => {
        work.requests.delete(request)
        work.queuedKeys.delete(next.key)
        this.pumpQueue(work)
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
    for (const el of this.originalLabels.keys()) {
      if (el.getAttribute('data-ag-prism-label-kind') === kind) {
        this.restoreLabel(el)
      }
    }
  }

  private restoreLabel(el: HTMLElement): void {
    const original = this.originalLabels.get(el)
    if (original !== undefined && el.textContent.trim() === this.renderedLabels.get(el)) el.textContent = original
    el.removeAttribute('data-ag-prism-label-key')
    el.removeAttribute('data-ag-prism-label-kind')
    this.originalLabels.delete(el); this.renderedLabels.delete(el)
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
      if (el.textContent.trim() === this.renderedLabels.get(el)) el.textContent = original
      el.removeAttribute('data-ag-prism-label-key')
      el.removeAttribute('data-ag-prism-label-kind')
    }
    this.renderedLabels.clear()
    this.originalLabels.clear()
    this.syncViewAttribute()
  }
}
