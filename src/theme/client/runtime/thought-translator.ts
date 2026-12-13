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
import { createPrismDomObserver, type PrismDomSubscribe, type PrismDomSubscription, type PrismObserveVisibility } from './dom-observation.ts'
import type { PrismDomTasks, PrismScheduledTask } from './dom-tasks.ts'
import { BoundedTextCache } from './text-cache.ts'

/** Configuration options for {@link ThoughtTranslatorController}. */
export interface ThoughtTranslatorConfig {
  /** Host-owned output settings revision, included in every client cache identity. */
  settingsRevision?: string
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
  observeVisibility?: PrismObserveVisibility | undefined
  tasks?: PrismDomTasks | undefined
  doc?: Document | undefined
  win?: Window | undefined
}

interface ThoughtRpcTranslateResult {
  ok?: boolean
  cancelled?: boolean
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

type TranslationKind = 'thought' | 'toolSummary' | 'title'

interface RenderedThought {
  body: HTMLElement
  source: string
  container: HTMLElement
  key: string
}

const THOUGHT_SELECTOR = '[data-variant="think"], [data-testid="reasoning-row"], [data-reasoning-content]'
const TOOL_SUMMARY_SELECTOR = '[data-variant]:not([data-variant="think"]) [data-testid="tool-summary"], [data-variant]:not([data-variant="think"]) button[class*="fileLink"], [data-variant]:not([data-variant="think"]) [class*="summary"]'

const FILE_PILL_RE = /file:\/\/\/[^\s<>"'`)\]]+/g
const MAX_CONCURRENCY = 3
const SESSION_ROW_SELECTOR = '[data-session-row], [data-row-key^="session:"]'
const TRANSLATION_TARGETS = `${THOUGHT_SELECTOR}, ${TOOL_SUMMARY_SELECTOR}, ${SESSION_ROW_SELECTOR}`
const OWN_OVERLAY_SELECTOR = '.ag-prism-thought-translated'

/** Controller translating reasoning thoughts, tool summaries, and session titles. */
export class ThoughtTranslatorController {
  private mode: PrismThoughtTranslate = 'off'
  private trigger: PrismThoughtTrigger = 'preload'
  private view: PrismThoughtView = 'immersive'
  private translateToolSummaries = false
  private translateTitles = false
  private localeCode: PrismLocaleCode = 'en'
  private settingsRevision = ''
  private revisionGeneration = 0
  private onOpenOmni?: ((target: string) => void) | undefined
  private readonly doc: Document
  private readonly win: Window
  private attached = false
  private readonly observeDom: PrismDomSubscribe
  private readonly observeVisibility?: PrismObserveVisibility
  private readonly viewportTargets = new Map<HTMLElement, { visible: boolean; release: () => void }>()
  private observation: PrismDomSubscription | null = null
  private scanTimer: number | null = null
  private scanTask: PrismScheduledTask | undefined
  private readonly scanKey = Symbol('thought scan')
  private readonly tasks: PrismDomTasks | undefined
  private work: TranslationWork = { queue: [], queuedKeys: new Set(), requests: new Set() }
  private readonly caches = {
    thought: new BoundedTextCache<ThoughtRpcTranslateResult>(result => JSON.stringify(result).length),
    toolSummary: new BoundedTextCache<ThoughtRpcTranslateResult>(result => JSON.stringify(result).length, 64 * 1024, 600),
    title: new BoundedTextCache<ThoughtRpcTranslateResult>(result => JSON.stringify(result).length, 64 * 1024, 600),
  }
  private readonly renderedThoughts = new Map<HTMLElement, RenderedThought>()
  private readonly overlayOwners = new WeakMap<Element, HTMLElement>()
  private readonly originalLabels = new Map<HTMLElement, string>()
  private readonly renderedLabels = new Map<HTMLElement, string>()
  private readonly labelNodes = new Map<HTMLElement, Text>()
  private readonly appliedLabelText = new WeakMap<Text, string>()

  private readonly onClickExpand = (event: MouseEvent): void => {
    /* v8 ignore next -- listener bound only when mode !== off */
    if (this.mode === 'off') return
    const target = event.target
    this.scheduleScan(target instanceof Element && Boolean(target.closest(THOUGHT_SELECTOR)))
  }

  constructor(config: ThoughtTranslatorConfig) {
    this.doc = config.doc ?? document
    this.win = config.win ?? window
    const standalone = config.observeDom === undefined ? createPrismDomObserver(this.doc) : undefined
    this.observeDom = config.observeDom ?? standalone!.subscribe
    this.observeVisibility = config.observeVisibility ?? standalone?.observeVisibility
    this.tasks = config.tasks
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
    const prevRevision = this.settingsRevision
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
    if (typeof config.settingsRevision === 'string') this.settingsRevision = config.settingsRevision
    const hadOpenAction = this.onOpenOmni !== undefined
    if ('onOpenOmni' in config) this.onOpenOmni = config.onOpenOmni

    if (this.mode === 'off') {
      this.destroy()
      return
    }

    const outputChanged = prevMode !== this.mode || prevLocale !== this.localeCode
    const revisionChanged = prevRevision !== this.settingsRevision
    if (outputChanged || revisionChanged || prevTrigger !== this.trigger
      || prevToolSummaries !== this.translateToolSummaries || prevTitles !== this.translateTitles) {
      this.cancelPendingTranslations()
      this.releaseViewportTargets()
    }
    // Revisions are content hashes. On A → B → A the first A may still be
    // readable while B is pending, but it must not suppress the new A request.
    if (revisionChanged) this.revisionGeneration++
    if (outputChanged || revisionChanged) this.clearCaches()
    if (outputChanged) this.restoreAllRenderedDom()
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
    ], (records) => {
      if (this.mode === 'off') return
      const relevant = records.filter(record => !this.isOwnMutation(record))
      if (relevant.length === 0) return
      this.backfillCached(relevant)
      this.scheduleScan()
    })
    this.attached = true
    this.scanNow()
  }

  /** Disable translation, abort owned HTTP requests, and restore original DOM nodes. */
  destroy(): void {
    this.mode = 'off'
    this.scanTask?.cancel()
    this.scanTask = undefined
    if (this.scanTimer !== null) {
      this.win.clearTimeout(this.scanTimer)
      this.scanTimer = null
    }
    this.observation?.unsubscribe()
    this.observation = null
    this.releaseViewportTargets()
    this.cancelPendingTranslations()
    this.clearCaches()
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
    this.clearCaches()
    this.restoreAllRenderedDom()
    if (this.mode !== 'off') {
      this.scanNow()
    }
  }

  /** Scan visible thought blocks, tool summaries, and session titles for translation. */
  scanNow(): void {
    if (this.mode === 'off') return
    for (const [target, state] of this.viewportTargets) {
      if (target.isConnected) continue
      this.viewportTargets.delete(target)
      state.release()
    }
    for (const el of this.originalLabels.keys()) if (!el.isConnected) this.restoreLabel(el)
    for (const [block, rendered] of this.renderedThoughts) {
      if (!block.isConnected || !rendered.body.isConnected) this.restoreThought(block)
    }
    this.work.queue = this.work.queue.filter(job => {
      if (job.isRelevant()) return true
      this.work.queuedKeys.delete(job.key)
      return false
    })
    this.syncViewAttribute()

    const thoughts = Array.from(this.doc.querySelectorAll<HTMLElement>(THOUGHT_SELECTOR))
    for (const block of thoughts) {
      if (block.parentElement?.closest(THOUGHT_SELECTOR) !== null) continue
      this.scanThought(block)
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

  private clearCaches(): void {
    for (const cache of Object.values(this.caches)) cache.clear()
  }

  private cacheKey(kind: TranslationKind, text: string): string {
    return `${this.revisionGeneration}:${this.settingsRevision}::${kind}::${this.mode}::${this.localeCode}::${text}`
  }

  private releaseViewportTargets(): void {
    for (const state of this.viewportTargets.values()) state.release()
    this.viewportTargets.clear()
  }

  /** Cold work follows the beta.10 800px viewport band. Cache hydration is independent of it. */
  private isNearViewport(target: HTMLElement): boolean {
    if (!this.observeVisibility) return true
    const observed = this.viewportTargets.get(target)
    if (observed) return observed.visible
    const state = { visible: false, release: () => {} }
    this.viewportTargets.set(target, state)
    state.release = this.observeVisibility(target, ({ visible }) => {
      if (state !== this.viewportTargets.get(target) || state.visible === visible) return
      state.visible = visible
      if (visible && target.isConnected) this.scheduleScan(true)
    }, { root: 'nearest-scroll', rootMargin: '800px 0px' })
    return state.visible
  }

  private scanThought(block: HTMLElement, cacheOnly = false): void {
    const body = this.findThoughtBody(block)
    const rendered = this.renderedThoughts.get(block)
    if (rendered && (rendered.body !== body || body?.textContent !== rendered.source
      || block.getAttribute('data-state') === 'running')) this.restoreThought(block)
    if (!body || block.getAttribute('data-state') === 'running') return
    if (this.trigger === 'expand' && this.isCollapsedBlock(block)) return
    const source = this.getSourceText(body)
    if (source.trim()) this.ensureThoughtTranslated(block, body, source, false, cacheOnly)
  }

  /** Mutations made by overlays/label text must settle without starting another scan. */
  private isOwnMutation(record: MutationRecord): boolean {
    const target = record.target.nodeType === 1 ? record.target as Element : record.target.parentElement
    if (target?.closest(OWN_OVERLAY_SELECTOR)) return true
    if (record.type === 'characterData') {
      const node = record.target as Text
      if (node.data === this.appliedLabelText.get(node)) return true
    }
    if (record.type === 'childList') {
      const nodes = [...record.addedNodes, ...record.removedNodes]
      return nodes.length > 0 && nodes.every(node => {
        if (node.nodeType !== 1 || !(node as Element).matches(OWN_OVERLAY_SELECTOR)) return false
        const owner = this.overlayOwners.get(node as Element)
        const rendered = owner && this.renderedThoughts.get(owner)
        return !rendered || rendered.body.nextElementSibling === node
      })
    }
    return false
  }

  /** Cache hits run in the observer microtask, before paint, without layout reads or RPC. */
  private backfillCached(records: readonly MutationRecord[]): void {
    const deadline = this.win.performance.now() + 1.5
    const seen = new Set<Element>()
    let remaining = 32
    const visit = (el: HTMLElement): void => {
      if (seen.has(el) || !el.isConnected || remaining <= 0 || this.win.performance.now() >= deadline) return
      seen.add(el); remaining -= 1
      if (el.matches(THOUGHT_SELECTOR)) {
        if (!el.parentElement?.closest(THOUGHT_SELECTOR)) this.scanThought(el, true)
      } else if (this.translateToolSummaries && el.matches(TOOL_SUMMARY_SELECTOR)) {
        this.ensureInlineLabelTranslated(el, 'toolSummary', true)
      } else if (this.translateTitles && el.matches(SESSION_ROW_SELECTOR)) {
        for (const title of this.findSessionTitleNodes(el)) this.ensureInlineLabelTranslated(title, 'title', true)
      }
    }
    for (const record of records) {
      if (remaining <= 0 || this.win.performance.now() >= deadline) break
      const target = record.target.nodeType === 1 ? record.target as Element : record.target.parentElement
      // A changed/reused Text node belongs to its nearest native translation target.
      for (let el = target?.closest<HTMLElement>(TRANSLATION_TARGETS); el; el = el.parentElement?.closest<HTMLElement>(TRANSLATION_TARGETS)) visit(el)
      if (record.type !== 'childList') continue
      for (const node of record.removedNodes) {
        if (node.nodeType !== 1) continue
        const owner = this.overlayOwners.get(node as Element)
        if (owner) visit(owner)
      }
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1 || !node.isConnected) continue
        const root = node as HTMLElement
        visit(root)
        for (const el of root.querySelectorAll<HTMLElement>(TRANSLATION_TARGETS)) {
          if (remaining <= 0 || this.win.performance.now() >= deadline) break
          visit(el)
        }
      }
    }
  }

  private isCollapsedBlock(block: HTMLElement): boolean {
    if (block.getAttribute('data-state') === 'collapsed') return true
    if (block.getAttribute('aria-expanded') === 'false') return true
    const disclosure = block.querySelector('[data-disclosure-row]')
    if (disclosure?.getAttribute('aria-expanded') === 'false') return true
    return false
  }

  private findSessionTitleNodes(root: Document | HTMLElement = this.doc): HTMLElement[] {
    const out: HTMLElement[] = [...root.querySelectorAll<HTMLElement>('[data-row-key^="session:"] > span:nth-child(2)')]
    const rows = Array.from(root.querySelectorAll<HTMLElement>('[data-session-row]'))
    if (root.nodeType === 1) {
      const el = root as HTMLElement
      if (el.matches('[data-row-key^="session:"]')) {
        const title = el.querySelector<HTMLElement>(':scope > span:nth-child(2)')
        if (title) out.push(title)
      }
      if (el.matches('[data-session-row]')) rows.unshift(el)
    }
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

  private scheduleScan(urgent = false): void {
    if (this.mode === 'off') return
    if (this.tasks) {
      if (this.scanTask) {
        if (urgent) this.scanTask.promote('user-visible', 25)
        return
      }
      this.scanTask = this.tasks.schedule(this.scanKey, () => {
        this.scanTask = undefined
        this.scanNow()
      }, { priority: urgent ? 'user-visible' : 'background', delay: urgent ? 25 : 55 })
      return
    }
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
    return bodyEl.textContent
  }

  private ensureThoughtTranslated(
    block: HTMLElement,
    bodyEl: HTMLElement,
    rawText: string,
    forceRefresh: boolean,
    cacheOnly = false,
  ): void {
    const cacheKey = this.cacheKey('thought', rawText)
    const rendered = this.renderedThoughts.get(block)
    if (!forceRefresh && rendered?.key === cacheKey && rendered.body === bodyEl && bodyEl.nextElementSibling === rendered.container
      && block.getAttribute('data-ag-prism-thought-rendered') === cacheKey
      && bodyEl.getAttribute('data-ag-prism-thought-source') === rawText) {
      return
    }
    const cached = forceRefresh ? undefined : this.caches.thought.get(cacheKey)
    if (cached) {
      this.renderThoughtOverlay(block, bodyEl, cacheKey, cached)
      return
    }
    if (cacheOnly || !forceRefresh && !this.isNearViewport(block)) return

    const priority = this.computeViewportPriority(block)
    const work = this.work
    this.enqueue({
      key: cacheKey,
      priority,
      isRelevant: () => this.isCurrentThought(block, bodyEl, rawText)
        && (forceRefresh || this.isNearViewport(block)),
      run: async (signal) => {
        const result = await this.requestTranslation(rawText, 'thought', signal, forceRefresh)
        if (!result || signal.aborted || this.work !== work) return
        if (result.translatedText.trim() && !result.error && result.ok !== false) {
          this.caches.thought.set(cacheKey, result)
          if (forceRefresh) {
            // Already rendered peers would otherwise skip the refresh on the next scan.
            for (const [peer, rendered] of this.renderedThoughts) {
              if (peer !== block && rendered.key === cacheKey && this.isCurrentThought(peer, rendered.body, rawText)) {
                this.renderThoughtOverlay(peer, rendered.body, cacheKey, result)
              }
            }
          }
          this.scheduleScan() // Hydrate peers which shared this deduplicated request.
        }
        if (this.isCurrentThought(block, bodyEl, rawText)) {
          this.renderThoughtOverlay(block, bodyEl, cacheKey, result)
        }
      },
    })
  }

  private isCurrentThought(block: HTMLElement, body: HTMLElement, source: string): boolean {
    return block.isConnected && block.matches(THOUGHT_SELECTOR) && body.isConnected && this.findThoughtBody(block) === body
      && body.textContent === source && block.getAttribute('data-state') !== 'running'
      && (this.trigger !== 'expand' || !this.isCollapsedBlock(block))
  }

  private renderThoughtOverlay(
    block: HTMLElement,
    bodyEl: HTMLElement,
    cacheKey: string,
    result: ThoughtRpcTranslateResult,
  ): void {
    // The immersive CSS hides this marker. Publish it only with a ready overlay,
    // so a cold, failed or cancelled request never leaves an empty native body.
    bodyEl.setAttribute('data-ag-prism-thought-source', this.getSourceText(bodyEl))
    bodyEl.setAttribute('data-ag-prism-thought-view', this.view)
    block.setAttribute('data-ag-prism-thought-rendered', cacheKey)

    let container = this.renderedThoughts.get(block)?.container
    if (!container) {
      container = this.doc.createElement('div')
      container.className = 'ag-prism-thought-translated'
      container.setAttribute('data-testid', 'prism-thought-translated')
    }
    if (bodyEl.nextElementSibling !== container) bodyEl.insertAdjacentElement('afterend', container)
    this.renderedThoughts.set(block, { body: bodyEl, source: this.getSourceText(bodyEl), container, key: cacheKey })
    this.overlayOwners.set(container, block)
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
      if (this.mode === 'off' || !retryBtn.isConnected || !container.isConnected || this.renderedThoughts.get(block)?.container !== container) return
      this.caches.thought.delete(cacheKey)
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
    cacheOnly = false,
  ): void {
    const textNode = this.findLabelTextNode(el)
    if (this.labelNodes.has(el) && this.labelNodes.get(el) !== textNode) this.restoreLabel(el)
    // Keep native icons, nested controls and framework-owned Text nodes intact.
    if (!textNode) return
    const current = textNode.data
    const previous = this.originalLabels.get(el)
    const original = previous !== undefined && (current === previous || current === this.renderedLabels.get(el)) ? previous : current
    if (!original.trim()) return
    if (previous !== original) {
      this.originalLabels.set(el, original)
      this.labelNodes.set(el, textNode)
      this.renderedLabels.delete(el)
      el.removeAttribute('data-ag-prism-label-key')
      el.setAttribute('data-ag-prism-label-kind', kind)
    }
    const cacheKey = this.cacheKey(kind, original.trim())
    if (el.getAttribute('data-ag-prism-label-key') === cacheKey && current === this.renderedLabels.get(el)) return

    const cache = this.caches[kind]
    const cached = cache.get(cacheKey)
    if (cached && cached.translatedText) {
      this.renderLabel(el, textNode, original, cacheKey, cached.translatedText)
      return
    }
    if (cacheOnly || !this.isNearViewport(el)) return

    const work = this.work
    const isRelevant = (): boolean => {
      const row = el.closest<HTMLElement>(SESSION_ROW_SELECTOR)
      return el.isConnected && this.findLabelTextNode(el) === textNode && this.labelNodes.get(el) === textNode
        && this.originalLabels.get(el) === original && [original, this.renderedLabels.get(el)].includes(textNode.data)
        && (kind === 'title' ? row !== null && this.findSessionTitleNodes(row).includes(el) : el.matches(TOOL_SUMMARY_SELECTOR))
    }
    this.enqueue({
      key: cacheKey,
      isRelevant: () => isRelevant() && this.isNearViewport(el),
      priority: this.computeViewportPriority(el),
      run: async (signal) => {
        const res = await this.requestTranslation(original.trim(), kind, signal)
        if (!res || signal.aborted || this.work !== work) return
        if (kind === 'toolSummary' && !this.translateToolSummaries) return
        if (kind === 'title' && !this.translateTitles) return
        if (res.translatedText && !res.error && res.ok !== false) {
          cache.set(cacheKey, res)
          this.scheduleScan()
        }
        if (res.translatedText && res.ok !== false && isRelevant()) {
          this.renderLabel(el, textNode, original, cacheKey, res.translatedText)
        }
      },
    })
  }

  private findLabelTextNode(el: HTMLElement): Text | null {
    const ignored = 'svg, code, pre, script, style, noscript, input, textarea, [contenteditable], [data-file-path], [data-ag-prism-root], .ag-prism-thought-translated'
    if (el.closest(ignored)) return null
    const walker = this.doc.createTreeWalker(el, 5, {
      acceptNode: node => node.nodeType === 1 && (node as Element).matches(`${ignored}, button, a, [role="button"]`) ? 2 : 1,
    })
    let found: Text | null = null
    // Labels with multiple independent text fragments stay under native ownership.
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType !== 3 || !(node as Text).data.trim()) continue
      if (found) return null
      found = node as Text
    }
    return found
  }

  private renderLabel(el: HTMLElement, node: Text, original: string, key: string, text: string): void {
    const trimmed = original.trim()
    const start = original.indexOf(trimmed)
    const rendered = original.slice(0, start) + text + original.slice(start + trimmed.length)
    if (node.data !== rendered) node.data = rendered
    if (el.getAttribute('data-ag-prism-label-key') !== key) el.setAttribute('data-ag-prism-label-key', key)
    this.renderedLabels.set(el, rendered)
    this.appliedLabelText.set(node, rendered)
  }

  private async requestTranslation(
    text: string,
    kind: TranslationKind,
    signal: AbortSignal,
    forceRefresh = false,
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
          ...(forceRefresh ? { noCache: true } : {}),
        },
        signal,
        doc: this.doc,
      })
      if (response.cancelled) return undefined
      if (typeof response.translatedText !== 'string') {
        return { ...response, translatedText: '', error: response.error ?? 'Translation failed' }
      }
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
    const node = this.labelNodes.get(el)
    if (node && original !== undefined && node.data === this.renderedLabels.get(el)) node.data = original
    if (node) this.appliedLabelText.delete(node)
    el.removeAttribute('data-ag-prism-label-key')
    el.removeAttribute('data-ag-prism-label-kind')
    this.originalLabels.delete(el); this.renderedLabels.delete(el); this.labelNodes.delete(el)
  }

  private restoreThought(block: HTMLElement): void {
    const rendered = this.renderedThoughts.get(block)
    if (rendered) this.overlayOwners.delete(rendered.container)
    rendered?.container.remove()
    rendered?.body.removeAttribute('data-ag-prism-thought-source')
    rendered?.body.removeAttribute('data-ag-prism-thought-view')
    block.removeAttribute('data-ag-prism-thought-rendered')
    this.renderedThoughts.delete(block)
  }

  private restoreAllRenderedDom(): void {
    for (const block of this.renderedThoughts.keys()) this.restoreThought(block)
    this.doc.querySelectorAll('.ag-prism-thought-translated').forEach((n) =>{  n.remove() })
    this.doc.querySelectorAll<HTMLElement>('[data-ag-prism-thought-rendered]').forEach((el) => {
      el.removeAttribute('data-ag-prism-thought-rendered')
    })
    this.doc.querySelectorAll<HTMLElement>('[data-ag-prism-thought-source]').forEach((el) => {
      el.removeAttribute('data-ag-prism-thought-source')
      el.removeAttribute('data-ag-prism-thought-view')
    })
    for (const el of this.originalLabels.keys()) this.restoreLabel(el)
    this.syncViewAttribute()
  }
}
