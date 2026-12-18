/**
 * Feature #20 — Chain-of-Thought, Tool Summary & Session Title Translator Controller.
 * Zero DOM/observer/network footprint when `mode === 'off'`.
 * Enforces concurrency=3 viewport-first queue, `file://` pill preservation,
 * immersive/bilingual views, fallback badge + retry, and lossless title restore.
 */

import { translatePrism, type PrismI18nKey, type PrismLocaleCode } from '../../shared/i18n.ts'
import type {
  PrismThoughtTranslate,
  PrismThoughtTrigger,
  PrismThoughtView,
} from '../../shared/schema.ts'
import {
  classifyThoughtFailureReason,
  isThoughtLabelCandidate,
  isVerifiedTargetThought,
  lookupStaticToolVerb,
  sanitizeThoughtFailureDetail,
  type ThoughtFailureLike,
  type ThoughtFailureReason,
} from '../../shared/thought-language.ts'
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
  skipped?: boolean
  translatedText: string
  engine?: string
  fallbackUsed?: boolean
  fallbackReason?: string
  error?: string
  detail?: string
  reason?: string
  code?: string
  status?: number
  offline?: boolean
  timeout?: boolean
}

interface ThoughtRpcBatchTranslateResult {
  ok?: boolean
  cancelled?: boolean
  items?: unknown[]
  skipped?: unknown[]
  errors?: unknown[]
  reasons?: unknown[]
  codes?: unknown[]
  statuses?: unknown[]
  engines?: unknown[]
  fallbackReasons?: unknown[]
  engine?: string
  error?: string
  reason?: string
  code?: string
  status?: number
  transportError?: boolean
}

interface QueueJob {
  key: string
  /** Additional deduplication keys owned by a coalesced label batch. */
  keys?: readonly string[]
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
type InlineLabelKind = 'toolSummary' | 'title'

interface RenderedThought {
  body: HTMLElement
  source: string
  container: HTMLElement
  key: string
  translatedText: string
  failed: boolean
  manualShowRaw: boolean
}

interface FailureCooldown {
  count: number
  until: number
  reason: ThoughtFailureReason
  error: string
}

interface PendingLabel {
  el: HTMLElement
  textNode: Text
  original: string
  cacheKey: string
  kind: InlineLabelKind
  isRelevant: () => boolean
}

interface PendingLabelGroup {
  cacheKey: string
  original: string
  candidates: PendingLabel[]
}

const THOUGHT_SELECTOR = '[data-variant="think"], [data-testid="reasoning-row"], [data-reasoning-content]'
const TOOL_SUMMARY_SELECTOR = '[data-variant]:not([data-variant="think"]) [data-testid="tool-summary"], [data-variant]:not([data-variant="think"]) button[class*="fileLink"], [data-variant]:not([data-variant="think"]) [class*="summary"]'

const INLINE_MARKDOWN_RE =
  /(`+)([^`\n]*?)\1|!?\[([^\]\n]+)\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)\)|\*\*([^*\n]+?)\*\*|(file:\/\/\/[^\s<>"'`)\]]+|https?:\/\/[^\s<>"'`)\]]+|(?:[A-Za-z]:[\\/]|\.{1,2}[\\/]|\/(?:[A-Za-z0-9_.@-]+\/)+)(?:[^\s<>"'`)\]]+)|(?:[A-Za-z0-9_.@-]+[\\/])+[A-Za-z0-9_.@-]+\.[A-Za-z][A-Za-z0-9]{0,7}(?::\d+(?:-\d+)?|#L\d+(?:-L?\d+)?)?|\b[A-Za-z0-9_][A-Za-z0-9_.-]*\.(?:tsx?|jsx?|mjs|cjs|json|jsonl|mdx?|txt|py|rs|go|java|kt|rb|php|cs|ya?ml|toml|xml|html?|css|scss|less|sh|ps1|bat|cmd|sql|pdf|png|jpe?g|gif|webp|svg|zip|tar|gz|env|ini|cfg|conf|lock|parquet|sqlite)(?::\d+(?:-\d+)?|#L\d+(?:-L?\d+)?)?\b)/g
const MAX_CONCURRENCY = 3
const LABEL_BATCH_THRESHOLD = 4
const LABEL_BATCH_MAX = 24
const FAILURE_COOLDOWN_MS = [15_000, 45_000, 120_000] as const
const FAILURE_COOLDOWN_LIMIT = 512
const SESSION_ROW_SELECTOR = '[data-session-row], [data-row-key^="session:"]'
const TRANSLATION_TARGETS = `${THOUGHT_SELECTOR}, ${TOOL_SUMMARY_SELECTOR}, ${SESSION_ROW_SELECTOR}`
const OWN_OVERLAY_SELECTOR = '.ag-prism-thought-translated'
const LEGACY_BATCH_UNSUPPORTED_RE =
  /HTTP (?:400|404|405|501)|unknown(?: thought)? action|unsupported(?: thought)? (?:action|batch)|method not allowed|not implemented|translate-batch (?:is )?(?:unknown|unsupported|not supported)/i
const FAILURE_I18N_KEYS: Readonly<Record<ThoughtFailureReason, PrismI18nKey>> = {
  proxy: 'thoughtFailureProxy',
  ratelimit: 'thoughtFailureRateLimit',
  mt_ratelimit: 'thoughtFailureMtRateLimit',
  auth: 'thoughtFailureAuth',
  timeout: 'thoughtFailureTimeout',
  offline: 'thoughtFailureOffline',
  insecure_http: 'thoughtFailureInsecureHttp',
  generic: 'thoughtFailureGeneric',
}
const CACHE_KEY_VERSION = 'thought-key-v4'

/**
 * A stable two-lane digest for long-lived cache identities. Length is included
 * so the 32-bit lanes remain cheap to compute on streaming text while keeping
 * the stored key bounded.
 */
function hashCacheText(text: string): string {
  let first = 0xdeadbeef ^ text.length
  let second = 0x41c6ce57 ^ text.length
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    first = Math.imul(first ^ code, 2654435761)
    second = Math.imul(second ^ code, 1597334677)
  }
  first = Math.imul(first ^ (first >>> 16), 2246822507)
  first ^= Math.imul(second ^ (second >>> 13), 3266489909)
  second = Math.imul(second ^ (second >>> 16), 2246822507)
  second ^= Math.imul(first ^ (first >>> 13), 3266489909)
  return `${text.length.toString(36)}.${(second >>> 0).toString(36).padStart(7, '0')}${(first >>> 0).toString(36).padStart(7, '0')}`
}

/** Project inline Markdown syntax without retaining its prose in the cache key. */
function inlineMarkdownSkeleton(text: string): string {
  const tokens: string[] = []
  const tokenRe = new RegExp(INLINE_MARKDOWN_RE.source, 'g')
  let match: RegExpExecArray | null
  while ((match = tokenRe.exec(text)) !== null) {
    if (match[2] !== undefined) tokens.push(`code${match[1]?.length ?? 0}`)
    else if (match[3] !== undefined && match[4] !== undefined) tokens.push('link')
    else if (match[5] !== undefined) tokens.push('strong')
    else if (match[6] !== undefined) tokens.push('reference')
  }
  return tokens.join(',')
}

/**
 * A compact structural projection of the source. The exact source digest is
 * added separately, so upstream-style code/URL elision can never reuse a stale
 * translation when meaningful Markdown content changes.
 */
function markdownSkeleton(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const blocks: string[] = []
  let fenceChar = ''
  let fenceLength = 0
  for (const line of lines) {
    if (fenceChar) {
      const closeRe = new RegExp(`^ {0,3}${fenceChar}{${fenceLength},}\\s*$`)
      if (closeRe.test(line)) {
        blocks.push('fence-end')
        fenceChar = ''
        fenceLength = 0
      } else {
        blocks.push('code')
      }
      continue
    }
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (fence) {
      fenceChar = fence[1]?.[0] ?? '`'
      fenceLength = fence[1]?.length ?? 3
      blocks.push(`fence:${fenceChar}${fenceLength}:${inlineMarkdownSkeleton(fence[2] ?? '')}`)
      continue
    }
    if (!line.trim()) {
      blocks.push('blank')
      continue
    }
    const unordered = /^\s{0,3}[-*+]\s+(.*)$/.exec(line)
    if (unordered) {
      blocks.push(`ul:${inlineMarkdownSkeleton(unordered[1] ?? '')}`)
      continue
    }
    const ordered = /^\s{0,3}(\d{1,3})[.)]\s+(.*)$/.exec(line)
    if (ordered) {
      blocks.push(`ol:${Number(ordered[1])}:${inlineMarkdownSkeleton(ordered[2] ?? '')}`)
      continue
    }
    blocks.push(`p:${inlineMarkdownSkeleton(line)}`)
  }
  return blocks.join('|')
}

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
  private readonly failureCooldowns = new Map<string, FailureCooldown>()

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
      for (const key of job.keys ?? []) this.work.queuedKeys.delete(key)
      return false
    })
    this.syncViewAttribute()

    const thoughts = Array.from(this.doc.querySelectorAll<HTMLElement>(THOUGHT_SELECTOR))
    for (const block of thoughts) {
      if (block.parentElement?.closest(THOUGHT_SELECTOR) !== null) continue
      this.scanThought(block)
    }

    const pendingLabels: PendingLabel[] = []
    if (this.translateToolSummaries) {
      const summaries = Array.from(this.doc.querySelectorAll<HTMLElement>(TOOL_SUMMARY_SELECTOR))
      for (const el of summaries) {
        this.ensureInlineLabelTranslated(el, 'toolSummary', false, pendingLabels)
      }
    } else {
      this.restoreLabelsByKind('toolSummary')
    }

    if (this.translateTitles) {
      for (const el of this.findSessionTitleNodes()) {
        this.ensureInlineLabelTranslated(el, 'title', false, pendingLabels)
      }
    } else {
      this.restoreLabelsByKind('title')
    }
    this.flushPendingLabels(pendingLabels)
  }

  private clearCaches(): void {
    for (const cache of Object.values(this.caches)) cache.clear()
    this.failureCooldowns.clear()
  }

  private cacheKey(kind: TranslationKind, text: string): string {
    const source = text.replace(/\r\n?/g, '\n')
    const skeletonKey = kind === 'thought' ? hashCacheText(markdownSkeleton(source)) : 'text'
    return `${CACHE_KEY_VERSION}:${this.revisionGeneration}:${hashCacheText(this.settingsRevision)}:${kind}:${this.mode}:${this.localeCode}:${skeletonKey}:${hashCacheText(source)}`
  }

  private getFailureCooldown(cacheKey: string): FailureCooldown | null {
    const record = this.failureCooldowns.get(cacheKey)
    if (!record) return null
    if (Date.now() >= record.until) {
      this.failureCooldowns.delete(cacheKey)
      return null
    }
    return record
  }

  private recordRpcFailure(cacheKey: string, result: ThoughtRpcTranslateResult): void {
    if (result.cancelled === true || (result.skipped === true && result.ok !== false)) return
    const now = Date.now()
    const previous = this.failureCooldowns.get(cacheKey)
    const count = previous && now < previous.until ? previous.count + 1 : 1
    const metadata = result as ThoughtRpcTranslateResult & ThoughtFailureLike
    const reason = classifyThoughtFailureReason(metadata, this.mode)
    const detail = sanitizeThoughtFailureDetail(metadata)
    this.failureCooldowns.delete(cacheKey)
    this.failureCooldowns.set(cacheKey, {
      count,
      until: now + FAILURE_COOLDOWN_MS[Math.min(count - 1, FAILURE_COOLDOWN_MS.length - 1)]!,
      reason,
      error: detail || 'Translation failed',
    })
    while (this.failureCooldowns.size > FAILURE_COOLDOWN_LIMIT) {
      const oldest = this.failureCooldowns.keys().next().value as string | undefined
      if (oldest === undefined) break
      this.failureCooldowns.delete(oldest)
    }
  }

  private clearFailureCooldown(cacheKey: string): void {
    this.failureCooldowns.delete(cacheKey)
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
    if (isVerifiedTargetThought(rawText, this.localeCode)) {
      if (this.renderedThoughts.has(block)) this.restoreThought(block)
      return
    }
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
    const cooldown = forceRefresh ? null : this.getFailureCooldown(cacheKey)
    if (cooldown) {
      this.renderThoughtOverlay(block, bodyEl, cacheKey, {
        ok: false,
        translatedText: rawText,
        error: cooldown.error,
        reason: cooldown.reason,
      })
      return
    }

    const priority = this.computeViewportPriority(block)
    const work = this.work
    this.enqueue({
      key: cacheKey,
      priority,
      isRelevant: () => this.isCurrentThought(block, bodyEl, rawText)
        && (forceRefresh || this.isNearViewport(block)),
      run: async (signal) => {
        let result = await this.requestTranslation(rawText, 'thought', signal, forceRefresh)
        if (!result || signal.aborted || this.work !== work) return
        if (result.skipped && result.ok !== false) {
          this.clearFailureCooldown(cacheKey)
          if (this.isCurrentThought(block, bodyEl, rawText) && this.renderedThoughts.has(block)) {
            this.restoreThought(block)
          }
          return
        }
        if (result.translatedText.trim() && !result.error && result.ok !== false) {
          this.clearFailureCooldown(cacheKey)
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
        } else {
          if (!result.error && result.ok !== false) {
            result = { ...result, ok: false, error: 'Translation failed' }
          }
          this.recordRpcFailure(cacheKey, result)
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
    const previous = this.renderedThoughts.get(block)
    const manualShowRaw = previous?.container === container ? previous.manualShowRaw : false
    const failed = result.ok === false || typeof result.error === 'string'
    const translatedText = typeof result.translatedText === 'string' ? result.translatedText : ''
    this.renderedThoughts.set(block, {
      body: bodyEl,
      source: this.getSourceText(bodyEl),
      container,
      key: cacheKey,
      translatedText,
      failed,
      manualShowRaw,
    })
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

    if (failed) {
      const reason = classifyThoughtFailureReason(result, this.mode)
      const error = this.doc.createElement('span')
      error.className = 'ag-prism-thought-error'
      error.setAttribute('data-testid', 'prism-thought-error')
      error.setAttribute('data-fail-reason', reason)
      const reasonText = translatePrism(this.localeCode, FAILURE_I18N_KEYS[reason])
      const detail = sanitizeThoughtFailureDetail(result)
      error.textContent = reasonText
      if (detail) error.title = `${reasonText}: ${detail}`
      header.appendChild(error)
    }

    const showRaw = failed || manualShowRaw
    const rawBtn = this.doc.createElement('button')
    rawBtn.type = 'button'
    rawBtn.className = 'ag-prism-thought-raw-toggle'
    rawBtn.setAttribute('data-testid', 'prism-thought-raw-toggle')
    rawBtn.setAttribute('aria-pressed', String(showRaw))
    rawBtn.disabled = failed
    rawBtn.textContent = translatePrism(this.localeCode, showRaw ? 'thoughtHideOriginal' : 'thoughtSourceBadge')
    rawBtn.addEventListener('click', (ev) => {
      ev.preventDefault()
      ev.stopPropagation()
      if (this.mode === 'off' || !rawBtn.isConnected || !container.isConnected) return
      const rendered = this.renderedThoughts.get(block)
      if (!rendered || rendered.container !== container || rendered.key !== cacheKey) return
      this.setThoughtRawView(block, !rendered.manualShowRaw)
    })
    header.appendChild(rawBtn)

    const retryBtn = this.doc.createElement('button')
    retryBtn.type = 'button'
    retryBtn.className = 'ag-prism-thought-retry'
    retryBtn.setAttribute('data-testid', 'prism-thought-retry-btn')
    retryBtn.textContent = translatePrism(this.localeCode, 'thoughtRetryBtn')
    retryBtn.addEventListener('click', (ev) => {
      ev.stopPropagation()
      if (this.mode === 'off' || !retryBtn.isConnected || !container.isConnected || this.renderedThoughts.get(block)?.container !== container) return
      this.caches.thought.delete(cacheKey)
      this.clearFailureCooldown(cacheKey)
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
    if (failed) {
      this.appendStructuredThoughtText(content, this.getSourceText(bodyEl))
    } else {
      this.appendStructuredThoughtText(content, showRaw ? this.getSourceText(bodyEl) : translatedText)
    }
    container.appendChild(content)
    container.setAttribute('data-op-show-raw', showRaw ? '1' : '0')
    container.setAttribute('data-op-manual-raw', manualShowRaw ? '1' : '0')
  }

  private setThoughtRawView(block: HTMLElement, manualShowRaw: boolean): void {
    const rendered = this.renderedThoughts.get(block)
    if (!rendered) return
    rendered.manualShowRaw = manualShowRaw
    const { container, source, translatedText, failed } = rendered
    const content = container.querySelector<HTMLElement>('.ag-prism-thought-text')
    if (!content) return
    const showRaw = failed || manualShowRaw
    content.replaceChildren()
    if (failed) this.appendStructuredThoughtText(content, source)
    else this.appendStructuredThoughtText(content, manualShowRaw ? source : translatedText)
    container.setAttribute('data-op-show-raw', showRaw ? '1' : '0')
    container.setAttribute('data-op-manual-raw', manualShowRaw ? '1' : '0')
    const toggle = container.querySelector<HTMLButtonElement>('.ag-prism-thought-raw-toggle')
    if (toggle) {
      toggle.setAttribute('aria-pressed', String(showRaw))
      toggle.disabled = failed
      toggle.textContent = translatePrism(this.localeCode, showRaw ? 'thoughtHideOriginal' : 'thoughtSourceBadge')
    }
  }

  private appendStructuredThoughtText(host: HTMLElement, text: string): void {
    const source = String(text ?? '')
    const lines = source.split(/\r?\n/)
    let index = 0
    while (index < lines.length) {
      const line = lines[index] ?? ''
      if (!line.trim()) {
        index += 1
        continue
      }
      const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
      if (fence) {
        const marker = fence[1] ?? '```'
        const fenceChar = marker[0] === '~' ? '~' : '`'
        const closeRe = new RegExp(`^ {0,3}${fenceChar}{${marker.length},}\\s*$`)
        const codeLines: string[] = []
        let cursor = index + 1
        let closed = false
        while (cursor < lines.length) {
          const candidate = lines[cursor] ?? ''
          cursor += 1
          if (closeRe.test(candidate)) {
            closed = true
            break
          }
          codeLines.push(candidate)
        }
        const pre = this.doc.createElement('pre')
        pre.className = 'ag-prism-thought-pre'
        const code = this.doc.createElement('code')
        code.className = 'ag-prism-thought-code'
        code.textContent = codeLines.join('\n')
        pre.appendChild(code)
        host.appendChild(pre)
        index = closed ? cursor : lines.length
        continue
      }
      const unordered = /^\s{0,3}[-*+]\s+(.*)$/.exec(line)
      if (unordered) {
        const list = this.doc.createElement('ul')
        list.className = 'ag-prism-thought-ul'
        while (index < lines.length) {
          const item = /^\s{0,3}[-*+]\s+(.*)$/.exec(lines[index] ?? '')
          if (!item) break
          const li = this.doc.createElement('li')
          li.className = 'ag-prism-thought-li'
          this.appendInlineMarkdown(li, item[1] ?? '', 0)
          list.appendChild(li)
          index += 1
        }
        host.appendChild(list)
        continue
      }
      const ordered = /^\s{0,3}\d{1,3}[.)]\s+(.*)$/.exec(line)
      if (ordered) {
        const listStart = Number(/^\s{0,3}(\d{1,3})/.exec(line)?.[1] ?? '1')
        const list = this.doc.createElement('ol')
        list.className = 'ag-prism-thought-ol'
        if (Number.isFinite(listStart) && listStart !== 1) list.setAttribute('start', String(listStart))
        while (index < lines.length) {
          const item = /^\s{0,3}\d{1,3}[.)]\s+(.*)$/.exec(lines[index] ?? '')
          if (!item) break
          const li = this.doc.createElement('li')
          li.className = 'ag-prism-thought-li'
          this.appendInlineMarkdown(li, item[1] ?? '', 0)
          list.appendChild(li)
          index += 1
        }
        host.appendChild(list)
        continue
      }
      const paragraph = this.doc.createElement('p')
      paragraph.className = 'ag-prism-thought-p'
      this.appendInlineMarkdown(paragraph, line, 0)
      index += 1
      while (index < lines.length) {
        const next = lines[index] ?? ''
        if (!next.trim() || /^\s{0,3}(?:`{3,}|~{3,})/.test(next)
          || /^\s{0,3}[-*+]\s+/.test(next) || /^\s{0,3}\d{1,3}[.)]\s+/.test(next)) break
        paragraph.appendChild(this.doc.createElement('br'))
        this.appendInlineMarkdown(paragraph, next, 0)
        index += 1
      }
      host.appendChild(paragraph)
    }
  }

  private appendInlineMarkdown(host: HTMLElement, text: string, depth: number): void {
    const tokenRe = new RegExp(INLINE_MARKDOWN_RE.source, 'g')
    let cursor = 0
    let match: RegExpExecArray | null
    while ((match = tokenRe.exec(text)) !== null) {
      if (match.index > cursor) host.appendChild(this.doc.createTextNode(text.slice(cursor, match.index)))
      if (match[2] !== undefined) {
        const code = this.doc.createElement('code')
        code.className = 'ag-prism-thought-code'
        code.textContent = match[2]
        host.appendChild(code)
      } else if (match[3] !== undefined && match[4] !== undefined) {
        this.appendMarkdownLink(host, match[3], match[4])
      } else if (match[5] !== undefined) {
        const strong = this.doc.createElement('strong')
        if (depth < 2) this.appendInlineMarkdown(strong, match[5], depth + 1)
        else strong.textContent = match[5]
        host.appendChild(strong)
      } else if (match[6] !== undefined) {
        const rawToken = match[6]
        let token = rawToken
        let trailing = ''
        if (/^(?:file:\/\/|https?:\/\/|[A-Za-z]:[\\/]|\.{1,2}[\\/]|\/)/i.test(token)) {
          const stripped = token.replace(/[.,;:!?]+$/, '')
          if (stripped) {
            trailing = token.slice(stripped.length)
            token = stripped
          }
        }
        if (/^https?:\/\//i.test(token)) {
          const anchor = this.doc.createElement('a')
          anchor.className = 'ag-prism-thought-link'
          anchor.href = token
          anchor.target = '_blank'
          anchor.rel = 'noopener noreferrer'
          anchor.textContent = token
          host.appendChild(anchor)
        } else {
          const isPath = !/^file:\/\//i.test(token)
          host.appendChild(this.createFileToken(token, token, isPath ? 'path' : 'uri'))
        }
        if (trailing) host.appendChild(this.doc.createTextNode(trailing))
      }
      cursor = match.index + match[0].length
    }
    if (cursor < text.length) host.appendChild(this.doc.createTextNode(text.slice(cursor)))
  }

  private appendMarkdownLink(host: HTMLElement, rawLabel: string, rawUrl: string): void {
    const label = rawLabel.trim().replace(/^`+|`+$/g, '').trim() || rawLabel.trim()
    const target = rawUrl.trim().replace(/^<|>$/g, '')
    if (!label || !target) {
      if (label) host.appendChild(this.doc.createTextNode(label))
      return
    }
    if (/^(?:https?|mailto|tel):/i.test(target)) {
      const anchor = this.doc.createElement('a')
      anchor.className = 'ag-prism-thought-link'
      anchor.href = target
      anchor.target = '_blank'
      anchor.rel = 'noopener noreferrer'
      anchor.textContent = label
      host.appendChild(anchor)
      return
    }
    if (/^file:\/\//i.test(target)) {
      if (!/^file:\/\/\/[^\s<>"'`)\u0000-\u001f]+$/i.test(target)) {
        host.appendChild(this.doc.createTextNode(label))
        return
      }
      host.appendChild(this.createFileToken(target, label, 'uri'))
      return
    }
    if (this.isNativePathTarget(target)) {
      host.appendChild(this.createFileToken(target, label, 'path'))
      return
    }
    host.appendChild(this.doc.createTextNode(label))
  }

  private isNativePathTarget(target: string): boolean {
    if (!target || /[\s<>"'`\u0000-\u001f]/.test(target)
      || /^(?![A-Za-z]:[\\/])[A-Za-z][A-Za-z0-9+.-]*:/.test(target)) return false
    const segment = '[A-Za-z0-9_.@-]+'
    const separator = '[\\\\/]'
    const suffix = '(?:#L\\d+(?:-L?\\d+)?|#[-A-Za-z0-9_.]+|:\\d+(?:-\\d+)?(?::\\d+)?)?'
    return new RegExp(
      `^(?:[A-Za-z]:${separator}(?:${segment}${separator})*${segment}(?:\\.[A-Za-z][A-Za-z0-9]{0,7})?`
      + `|${separator}{2}(?:${segment}${separator}?)+`
      + `|(?:${separator}${segment})+(?:${separator}|$)`
      + `|(?:${segment}${separator})+(?:${segment}(?:\\.[A-Za-z][A-Za-z0-9]{0,7})?)?`
      + `|${segment}\\.[A-Za-z][A-Za-z0-9]{0,7})${suffix}$`,
    ).test(target)
  }

  private createFileToken(target: string, label = target, kind?: 'uri' | 'path'): HTMLElement {
    const tokenKind = kind ?? (/^file:\/\//i.test(target) ? 'uri' : 'path')
    const token = this.doc.createElement(this.onOpenOmni === undefined ? 'span' : 'button')
    token.setAttribute(tokenKind === 'uri' ? 'data-file-uri' : 'data-file-path', target)
    token.textContent = label
    if (this.onOpenOmni !== undefined) {
      token.setAttribute('type', 'button')
      token.className = 'ag-prism-file-pill'
      token.addEventListener('click', (ev) => {
        ev.preventDefault()
        ev.stopPropagation()
        if (this.mode !== 'off' && this.doc.contains(token) && token.closest('.ag-prism-thought-translated')) {
          this.onOpenOmni?.(target)
        }
      })
    }
    return token
  }

  private syncFileActions(): void {
    for (const token of this.doc.querySelectorAll<HTMLElement>('.ag-prism-thought-translated [data-file-uri], .ag-prism-thought-translated [data-file-path]')) {
      if ((token.tagName === 'BUTTON') === (this.onOpenOmni !== undefined)) continue
      const uri = token.getAttribute('data-file-uri')
      const path = token.getAttribute('data-file-path')
      const target = uri ?? path
      if (target !== null) {
        token.replaceWith(this.createFileToken(target, token.textContent ?? target, uri !== null ? 'uri' : 'path'))
      }
    }
  }

  private ensureInlineLabelTranslated(
    el: HTMLElement,
    kind: 'toolSummary' | 'title',
    cacheOnly = false,
    pendingLabels?: PendingLabel[],
  ): void {
    const textNode = this.findLabelTextNode(el)
    if (this.labelNodes.has(el) && this.labelNodes.get(el) !== textNode) this.restoreLabel(el)
    // Keep native icons, nested controls and framework-owned Text nodes intact.
    if (!textNode) return
    const current = textNode.data
    const previous = this.originalLabels.get(el)
    const original = previous !== undefined && (current === previous || current === this.renderedLabels.get(el)) ? previous : current
    const trimmed = original.trim()
    if (!trimmed) {
      if (this.originalLabels.has(el)) this.restoreLabel(el)
      return
    }
    const staticTranslation = kind === 'toolSummary'
      ? lookupStaticToolVerb(trimmed, this.localeCode)
      : null
    if (!staticTranslation && !isThoughtLabelCandidate(trimmed, kind, this.localeCode)) {
      if (this.originalLabels.has(el)) this.restoreLabel(el)
      return
    }
    if (previous !== original) {
      this.originalLabels.set(el, original)
      this.labelNodes.set(el, textNode)
      this.renderedLabels.delete(el)
      el.removeAttribute('data-ag-prism-label-key')
      el.setAttribute('data-ag-prism-label-kind', kind)
    }
    const cacheKey = this.cacheKey(kind, original.trim())
    if (el.getAttribute('data-ag-prism-label-key') === cacheKey && current === this.renderedLabels.get(el)) return
    if (staticTranslation) {
      this.clearFailureCooldown(cacheKey)
      this.renderLabel(el, textNode, original, cacheKey, staticTranslation)
      return
    }

    const cache = this.caches[kind]
    const cached = cache.get(cacheKey)
    if (cached && cached.translatedText) {
      this.renderLabel(el, textNode, original, cacheKey, cached.translatedText)
      return
    }
    if (cacheOnly || !this.isNearViewport(el)) return
    if (this.getFailureCooldown(cacheKey)) return

    const pending: PendingLabel = {
      el, textNode, original, cacheKey, kind,
      isRelevant: () => this.isLabelCurrent(el, kind, original, textNode) && this.isNearViewport(el),
    }
    if (pendingLabels) {
      pendingLabels.push(pending)
      return
    }
    this.enqueueLabelGroup(kind, { cacheKey, original: trimmed, candidates: [pending] })
  }

  private isLabelCurrent(el: HTMLElement, kind: InlineLabelKind, original: string, textNode: Text): boolean {
    const row = el.closest<HTMLElement>(SESSION_ROW_SELECTOR)
    return el.isConnected && this.findLabelTextNode(el) === textNode && this.labelNodes.get(el) === textNode
      && this.originalLabels.get(el) === original && [original, this.renderedLabels.get(el)].includes(textNode.data)
      && (kind === 'title' ? row !== null && this.findSessionTitleNodes(row).includes(el) : el.matches(TOOL_SUMMARY_SELECTOR))
  }

  private flushPendingLabels(pendingLabels: readonly PendingLabel[]): void {
    if (pendingLabels.length === 0) return
    const byKind = new Map<InlineLabelKind, Map<string, PendingLabel[]>>()
    for (const pending of pendingLabels) {
      if (this.work.queuedKeys.has(pending.cacheKey) || !pending.isRelevant()) continue
      let groups = byKind.get(pending.kind)
      if (!groups) {
        groups = new Map()
        byKind.set(pending.kind, groups)
      }
      const candidates = groups.get(pending.cacheKey)
      if (candidates) candidates.push(pending)
      else groups.set(pending.cacheKey, [pending])
    }
    for (const [kind, byKey] of byKind) {
      const groups: PendingLabelGroup[] = Array.from(byKey, ([cacheKey, candidates]) => ({
        cacheKey,
        original: candidates[0]!.original.trim(),
        candidates,
      }))
      if (groups.length >= LABEL_BATCH_THRESHOLD && groups.length <= LABEL_BATCH_MAX) {
        this.enqueueLabelBatch(kind, groups)
      } else {
        for (const group of groups) this.enqueueLabelGroup(kind, group)
      }
    }
  }

  private enqueueLabelGroup(kind: InlineLabelKind, group: PendingLabelGroup): void {
    const work = this.work
    const first = group.candidates[0]
    if (!first) return
    this.enqueue({
      key: group.cacheKey,
      isRelevant: () => group.candidates.some(candidate => candidate.isRelevant()),
      priority: this.computeViewportPriority(first.el),
      run: async (signal) => {
        const res = await this.requestTranslation(group.original, kind, signal)
        if (!res || signal.aborted || this.work !== work) return
        if (res.skipped && res.ok !== false) {
          this.clearFailureCooldown(group.cacheKey)
          return
        }
        if (res.error || res.ok === false || !res.translatedText.trim()) {
          this.recordRpcFailure(
            group.cacheKey,
            res.error || res.ok === false ? res : { ...res, error: 'Translation failed' },
          )
          return
        }
        if (this.cacheLabelResult(kind, group.cacheKey, res)) {
          this.clearFailureCooldown(group.cacheKey)
          this.scheduleScan()
          this.renderLabelCandidates(group.candidates, res)
        }
      },
    })
  }

  private enqueueLabelBatch(kind: InlineLabelKind, groups: readonly PendingLabelGroup[]): void {
    const work = this.work
    const first = groups[0]
    if (!first) return
    const keys = groups.map(group => group.cacheKey)
    this.enqueue({
      key: keys[0]!,
      keys,
      isRelevant: () => groups.some(group => group.candidates.some(candidate => candidate.isRelevant())),
      priority: Math.min(...groups.map(group => this.computeViewportPriority(group.candidates[0]!.el))),
      run: async (signal) => {
        const response = await this.requestBatchTranslation(groups.map(group => group.original), kind, signal)
        if (!response || signal.aborted || this.work !== work) return
        let cachedAny = false
        if (!Array.isArray(response.items) || response.items.length !== groups.length) {
          if (this.isLegacyBatchUnsupported(response)) {
            for (const group of groups) {
              if (signal.aborted || this.work !== work) return
              if (!group.candidates.some(candidate => candidate.isRelevant())) continue
              const res = await this.requestTranslation(group.original, kind, signal)
              if (!res || signal.aborted || this.work !== work) return
              if (res.skipped && res.ok !== false) {
                this.clearFailureCooldown(group.cacheKey)
                continue
              }
              if (res.error || res.ok === false || !res.translatedText.trim()) {
                this.recordRpcFailure(
                  group.cacheKey,
                  res.error || res.ok === false ? res : { ...res, error: 'Translation failed' },
                )
                continue
              }
              if (this.cacheLabelResult(kind, group.cacheKey, res)) {
                this.clearFailureCooldown(group.cacheKey)
                cachedAny = true
                this.renderLabelCandidates(group.candidates, res)
              }
            }
            if (cachedAny) this.scheduleScan()
            return
          }
          const batchError = typeof response.error === 'string' && response.error.trim()
            ? response.error : 'Translation failed'
          for (const group of groups) {
            this.recordRpcFailure(group.cacheKey, {
              ok: false,
              translatedText: '',
              error: batchError,
              ...(typeof response.reason === 'string' ? { reason: response.reason } : {}),
              ...(typeof response.code === 'string' ? { code: response.code } : {}),
              ...(typeof response.status === 'number' ? { status: response.status } : {}),
            })
          }
          return
        }
        for (let index = 0; index < groups.length; index += 1) {
          const group = groups[index]!
          const failureError = response.errors?.[index]
          if (typeof failureError === 'string' && failureError.trim()) {
            const reason = response.reasons?.[index]
            const code = response.codes?.[index]
            const status = response.statuses?.[index]
            this.recordRpcFailure(group.cacheKey, {
              ok: false,
              translatedText: '',
              error: failureError,
              ...(typeof reason === 'string' ? { reason } : {}),
              ...(typeof code === 'string' ? { code } : {}),
              ...(typeof status === 'number' ? { status } : {}),
            })
            continue
          }
          const res = this.labelResultFromBatch(response, index)
          if (!res) {
            if (response.skipped?.[index] === true) {
              this.clearFailureCooldown(group.cacheKey)
            } else {
              const reason = response.reasons?.[index]
              const code = response.codes?.[index]
              const status = response.statuses?.[index]
              this.recordRpcFailure(group.cacheKey, {
                ok: false,
                translatedText: '',
                error: 'Translation failed',
                ...(typeof reason === 'string' ? { reason } : {}),
                ...(typeof code === 'string' ? { code } : {}),
                ...(typeof status === 'number' ? { status } : {}),
              })
            }
            continue
          }
          if (!this.cacheLabelResult(kind, group.cacheKey, res)) continue
          this.clearFailureCooldown(group.cacheKey)
          cachedAny = true
          this.renderLabelCandidates(group.candidates, res)
        }
        if (cachedAny) this.scheduleScan()
      },
    })
  }

  private cacheLabelResult(kind: InlineLabelKind, cacheKey: string, res: ThoughtRpcTranslateResult): boolean {
    if (!res || res.skipped || res.error || res.ok === false || !res.translatedText.trim()) return false
    if (kind === 'toolSummary' && !this.translateToolSummaries) return false
    if (kind === 'title' && !this.translateTitles) return false
    this.caches[kind].set(cacheKey, res)
    return true
  }

  private renderLabelCandidates(candidates: readonly PendingLabel[], res: ThoughtRpcTranslateResult): void {
    for (const candidate of candidates) {
      if (candidate.isRelevant()) {
        this.renderLabel(candidate.el, candidate.textNode, candidate.original, candidate.cacheKey, res.translatedText)
      }
    }
  }

  private labelResultFromBatch(response: ThoughtRpcBatchTranslateResult, index: number): ThoughtRpcTranslateResult | undefined {
    if (response.skipped?.[index] === true) return undefined
    const error = response.errors?.[index]
    if (typeof error === 'string' && error.trim()) return undefined
    const translatedText = typeof response.items?.[index] === 'string' ? response.items[index] as string : ''
    if (!translatedText.trim()) return undefined
    const engine = typeof response.engines?.[index] === 'string' ? response.engines[index] as string : response.engine
    const fallbackReason = typeof response.fallbackReasons?.[index] === 'string'
      ? response.fallbackReasons[index] as string : undefined
    const reason = typeof response.reasons?.[index] === 'string' ? response.reasons[index] as string : undefined
    const code = typeof response.codes?.[index] === 'string' ? response.codes[index] as string : undefined
    const status = typeof response.statuses?.[index] === 'number' ? response.statuses[index] as number : undefined
    return {
      ok: true,
      translatedText,
      ...(engine ? { engine } : {}),
      ...(engine === 'machine-fallback' ? { fallbackUsed: true } : {}),
      ...(fallbackReason ? { fallbackReason } : {}),
      ...(reason ? { reason } : {}),
      ...(code ? { code } : {}),
      ...(status !== undefined ? { status } : {}),
    }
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

  private async requestBatchTranslation(
    items: readonly string[],
    kind: InlineLabelKind,
    signal: AbortSignal,
  ): Promise<ThoughtRpcBatchTranslateResult | undefined> {
    try {
      const response = await callPrismApi<ThoughtRpcBatchTranslateResult>('/prism-api/thought/rpc', {
        method: 'POST',
        body: {
          action: 'translate-batch',
          items: [...items],
          mode: this.mode,
          targetLang: this.localeCode,
          kind,
          isToolSummary: kind === 'toolSummary',
        },
        signal,
        doc: this.doc,
      })
      if (response.cancelled) return undefined
      return response
    } catch (error) {
      if (signal.aborted) return undefined
      const message = error instanceof Error ? error.message : 'Translation failed'
      const compatibilityFailure = LEGACY_BATCH_UNSUPPORTED_RE.test(message)
      return { ok: false, error: message, transportError: !compatibilityFailure }
    }
  }

  private isLegacyBatchUnsupported(response: ThoughtRpcBatchTranslateResult): boolean {
    if (response.transportError === true) return false
    return typeof response.error === 'string' && LEGACY_BATCH_UNSUPPORTED_RE.test(response.error)
  }

  private jobKeys(job: QueueJob): readonly string[] {
    return job.keys && job.keys.length > 0 ? job.keys : [job.key]
  }

  private enqueue(job: QueueJob): void {
    const work = this.work
    const keys = this.jobKeys(job)
    if (this.mode === 'off' || keys.some(key => work.queuedKeys.has(key))) return
    for (const key of keys) work.queuedKeys.add(key)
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
      if (!next.isRelevant()) {
        for (const key of this.jobKeys(next)) work.queuedKeys.delete(key)
        continue
      }
      const request = new AbortController()
      work.requests.add(request)
      void next.run(request.signal).finally(() => {
        work.requests.delete(request)
        for (const key of this.jobKeys(next)) work.queuedKeys.delete(key)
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
