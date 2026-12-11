/**
 * Non-invasive Host UI zh-CN localization runtime for `@deepseek-ai/dsh-client-ui-prism`.
 *
 * Features:
 * - Pure text/attribute DOM updates (zero raw HTML string assignment)
 * - Lossless `WeakMap` snapshots for 100% clean `destroy()` restoration
 * - Boundary skips for chat prose, code blocks, SVG, inputs, file paths, and Prism UI
 * - 4-layer auto-yield + 3000ms ping-pong conflict circuit breaker
 */

import type { PrismHostLocalization } from '../../shared/schema.ts'
import { createPrismDomObserver, type PrismDomSubscribe, type PrismDomSubscription } from './dom-observation.ts'
import { isTranscriptTextChurn, NATIVE_ASSISTANT_PROSE } from './mutation-scope.ts'

/** Ping-pong conflict observation window in milliseconds. */
export const CONFLICT_WINDOW_MS = 3000
/** Per-node conflict count inside the window before exempting that node. */
export const NODE_CONFLICT_THRESHOLD = 3
/** Distinct conflicting nodes inside the window before yielding globally. */
export const GLOBAL_CONFLICT_NODE_THRESHOLD = 5

const IGNORED_TAGS = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE', 'SVG', 'CANVAS',
  'INPUT', 'TEXTAREA', 'SELECT', 'OPTION',
])

const TRANSLATABLE_ATTRS = ['title', 'placeholder', 'aria-label', 'data-tooltip', 'alt'] as const

const CHROME_ZH_ANCHORS = new Set(['设置', '新建会话', '模型', '通用', '插件', '外观'])

const HOST_ZH_DICT: Readonly<Record<string, string>> = {
  'New Session': '新建会话',
  'New Chat': '新建对话',
  Settings: '设置',
  General: '通用',
  Appearance: '外观',
  Language: '语言',
  Models: '模型',
  Plugins: '插件',
  Workspaces: '工作区',
  Close: '关闭',
  Cancel: '取消',
  Save: '保存',
  Copy: '复制',
  Copied: '已复制',
  Retry: '重试',
  Search: '搜索',
  Send: '发送',
  Stop: '停止',
  Think: '思考',
  'Agent Presets': '智能体预设',
  'Open Settings': '打开设置',
  'Toggle Sidebar': '切换侧边栏',
  'Collapse Sidebar': '收起侧边栏',
  'Expand Sidebar': '展开侧边栏',
  'Scroll to bottom': '回到底部',
  'Ask anything...': '输入任何问题…',
}

/** Narrow exact chrome strings adapted from beta.10 host-i18n/tr.json. */
const HOST_TR_DICT: Readonly<Record<string, string>> = {
  'New Chat': 'Yeni Sohbet',
  Settings: 'Ayarlar',
  General: 'Genel',
  Appearance: 'Görünüm',
  Language: 'Dil',
  Models: 'Modeller',
  Plugins: 'Eklentiler',
  Workspaces: 'Çalışma alanları',
  Close: 'Kapat',
  Cancel: 'İptal',
  Save: 'Kaydet',
  Copy: 'Kopyala',
  Copied: 'Kopyalandı',
  Retry: 'Yeniden Dene',
  Search: 'Ara',
  Stop: 'Durdur',
  'Open Settings': 'Ayarları Aç',
  'Toggle Sidebar': 'Kenar çubuğunu aç/kapat',
  'Scroll to bottom': 'Alta kaydır',
  Files: 'Dosyalar',
  Extensions: 'Uzantılar',
  Continue: 'Devam',
  Back: 'Geri',
  Next: 'Sonraki',
  Done: 'Bitti',
  Create: 'Oluştur',
  Delete: 'Sil',
  More: 'Daha fazla',
  Today: 'Bugün',
  Yesterday: 'Dün',
  Running: 'Çalışıyor',
  Paused: 'Duraklatıldı',
}

interface ConflictRecord {
  timestamps: number[]
}

/** Non-invasive Host UI zh-CN localizer with WeakMap rollback & circuit breaker. */
export class HostI18nRuntime {
  private readonly textSnapshots = new WeakMap<Text, string>()
  private readonly attrSnapshots = new WeakMap<Element, Map<string, string>>()
  private readonly appliedTextValues = new WeakMap<Text, string>()
  private readonly appliedAttrValues = new WeakMap<Element, Map<string, string>>()
  private readonly conflictMap = new WeakMap<Node, ConflictRecord>()
  private readonly exemptNodes = new WeakSet<Node>()
  private readonly trackedTextNodes = new Set<Text>()
  private readonly trackedElements = new Set<Element>()
  private globalConflictNodes = new Map<Node, number>()

  private domSubscription: PrismDomSubscription | null = null
  private activeDictionary: Readonly<Record<string, string>> = HOST_ZH_DICT
  private selfMutating = false
  private active = false
  private yieldedReason: string | null = null
  private delayTimer1: ReturnType<typeof setTimeout> | null = null
  private delayTimer2: ReturnType<typeof setTimeout> | null = null
  private destroyed = false
  private readonly pendingAdded = new Set<Element>()
  private addedWork: AbortController | undefined

  /**
   * @param doc - Target Document instance.
   * @param observeDom - Shared owner subscription; standalone instances observe locally.
   */
  /* v8 ignore next -- SSR default document guard */
  constructor(
    private readonly doc: Document | undefined = typeof document === 'undefined' ? undefined : document,
    private readonly observeDom?: PrismDomSubscribe,
    private readonly tasks?: Pick<import('./dom-tasks.ts').PrismDomTasks, 'runChunked'>,
  ) {}

  /**
   * Read the reason why the runtime yielded, or `null` if active/idle.
   * @returns Yield reason string or `null`.
   */
  getYieldReason(): string | null {
    return this.yieldedReason
  }

  /**
   * Check whether host localization is currently applied.
   * @returns True when active.
   */
  isActive(): boolean {
    return this.active
  }

  /**
   * Re-evaluate mode (`'auto' | 'on' | 'off'`) against host locale and external plugins.
   * @param mode - Configured `hostLocalization` mode.
   * @param hostLocale - Host locale hint (e.g. `'zh'` or `'en'`).
   */
  configure(mode: PrismHostLocalization, hostLocale?: string): void {
    if (this.destroyed || this.doc === undefined) return
    const localeDictionary = this.resolveHostDictionary(hostLocale)
    const shouldActivate = mode === 'on' || (mode === 'auto' && localeDictionary !== undefined)

    if (!shouldActivate) {
      this.deactivate()
      return
    }
    const nextDictionary = localeDictionary ?? HOST_ZH_DICT
    if (this.active && this.activeDictionary !== nextDictionary) this.deactivate()
    this.activeDictionary = nextDictionary
    if (this.hasExternalMarker()) {
      this.yieldAndRollback('external-plugin-marker')
      return
    }
    if (mode === 'auto' && nextDictionary === HOST_ZH_DICT && this.hasExistingZhAnchors(this.doc)) {
      this.yieldAndRollback('host-already-localized')
      return
    }
    /* v8 ignore next -- idempotent re-configure while already active */
    if (!this.active) {
      this.activate(this.doc)
    }
  }

  /**
   * Apply translation pass over an explicit root element (or `document.body`).
   * @param root - Root element to localize.
   * @returns Number of text/attribute entries translated.
   */
  translateSubtree(root?: Element): number {
    if (!this.active || this.destroyed || this.doc === undefined) return 0
    const container = root ?? this.doc.body
    if (this.isIgnoredContainer(container)) return 0

    let count = 0
    this.selfMutating = true
    try {
      const walker = this.doc.createTreeWalker(container, 5 /* SHOW_ELEMENT | SHOW_TEXT */, {
        acceptNode: node => node.nodeType === 1 && this.isIgnoredContainer(node as Element) ? 2 : 1,
      })
      let node: Node | null = walker.currentNode
      while (node !== null) {
        if (node.nodeType === 1) {
          const el = node as Element
          if (!this.isIgnoredContainer(el) && !this.exemptNodes.has(el)) {
            count += this.translateElementAttrs(el)
          }
        } else {
          const textNode = node as Text
          const parent = textNode.parentElement
          if (parent !== null && !this.isIgnoredContainer(parent) && !this.exemptNodes.has(textNode)) {
            if (this.translateTextNode(textNode)) count += 1
          }
        }
        node = walker.nextNode()
      }
    } finally {
      this.selfMutating = false
    }
    return count
  }

  /** Restore every translated text node & attribute from `WeakMap` snapshots and stop observing. */
  deactivate(): void {
    this.active = false
    this.stopObserver()
    this.clearDelayTimers()
    this.restoreAll()
  }

  /** Permanently destroy the runtime and restore all original host strings. */
  destroy(): void {
    this.destroyed = true
    this.deactivate()
  }

  private activate(doc: Document): void {
    this.active = true
    this.yieldedReason = null
    this.translateSubtree(doc.body)
    this.startObserver(doc)

    // Layer 2b delayed external-plugin rechecks (450ms & 1150ms)
    this.clearDelayTimers()
    this.delayTimer1 = setTimeout(() => {
      if (this.active && this.hasExternalMarker()) this.yieldAndRollback('delayed-external-450ms')
    }, 450)
    this.delayTimer2 = setTimeout(() => {
      /* v8 ignore next -- second delayed check runs when 450ms did not yield */
      if (this.active && this.hasExternalMarker()) this.yieldAndRollback('delayed-external-1150ms')
    }, 1150)
  }

  private yieldAndRollback(reason: string): void {
    this.yieldedReason = reason
    this.deactivate()
  }

  private startObserver(doc: Document): void {
    if (this.observeDom === undefined && typeof MutationObserver === 'undefined') return
    this.stopObserver()
    const subscribe = this.observeDom ?? createPrismDomObserver(doc).subscribe
    this.domSubscription = subscribe([{ target: doc.body, options: {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...TRANSLATABLE_ATTRS],
    } }], (records) => {
      /* v8 ignore next -- observer disconnects synchronously on deactivate() */
      if (!this.active || this.destroyed || this.selfMutating) return
      if (records.some(record => record.type === 'childList' && record.removedNodes.length > 0)) this.releaseDetached()
      // Keep single native edits synchronous. Yield only for bulk additions,
      // where one browser delivery may contain many independently mounted roots.
      const collect = this.tasks && (this.addedWork || records.reduce(
        (count, record) => count + (record.type === 'childList' ? record.addedNodes.length : 0), 0,
      ) > 24) ? new Set<Element>() : undefined
      const now = Date.now()
      for (const rec of records) {
        if (isTranscriptTextChurn(rec)) continue
        if (!rec.target.isConnected) continue
        if (rec.type === 'characterData') {
          const tn = rec.target as Text
          const applied = this.appliedTextValues.get(tn)
          if (applied !== undefined && tn.data !== applied && !this.exemptNodes.has(tn)) {
            if (this.recordConflict(tn, now)) return
          }
          const parent = tn.parentElement
          /* v8 ignore next -- text nodes inside ignored/exempt containers are skipped */
          if (parent !== null && !this.isIgnoredContainer(parent) && !this.exemptNodes.has(tn)) {
            this.selfMutating = true
            try {
              this.translateTextNode(tn)
            } finally {
              this.selfMutating = false
            }
          }
        } else if (rec.type === 'attributes' && rec.attributeName !== null) {
          const el = rec.target as Element
          const attr = rec.attributeName
          const appliedAttr = this.appliedAttrValues.get(el)?.get(attr)
          const currentAttr = el.getAttribute(attr)
          if (appliedAttr !== undefined && currentAttr !== appliedAttr && !this.exemptNodes.has(el)) {
            /* v8 ignore next -- single-attr exempt check vs multi-node breaker */
            if (this.recordConflict(el, now)) return
          }
          if (!this.isIgnoredContainer(el) && !this.exemptNodes.has(el)) {
            this.selfMutating = true
            try { this.translateElementAttrs(el) }
            finally { this.selfMutating = false }
          }
        } else {
          for (const added of rec.addedNodes) {
            if (!added.isConnected) continue
            if (added.nodeType === 1) {
              if (collect) collect.add(added as Element)
              else this.translateSubtree(added as Element)
            } else {
              const tn = added as Text
              const parent = tn.parentElement
              if (added.nodeType === 3 && parent !== null && !this.isIgnoredContainer(parent) && !this.exemptNodes.has(tn)) {
                this.selfMutating = true
                try {
                  this.translateTextNode(tn)
                } finally {
                  this.selfMutating = false
                }
              }
            }
          }
        }
      }
      if (collect?.size) this.queueAdded(collect)
    })
  }

  private queueAdded(elements: ReadonlySet<Element>): void {
    const tasks = this.tasks
    if (!tasks || !this.active) return
    for (const element of elements) this.pendingAdded.add(element)
    if (this.addedWork) return
    const controller = new AbortController()
    this.addedWork = controller
    const drain = async () => {
      try {
        while (this.pendingAdded.size && !controller.signal.aborted) {
          const batch = [...this.pendingAdded]
          this.pendingAdded.clear()
          await tasks.runChunked(batch, element => {
            if (element.isConnected) this.translateSubtree(element)
          }, { signal: controller.signal })
        }
      } finally {
        if (this.addedWork === controller) this.addedWork = undefined
      }
    }
    void drain().catch(error => console.error('[Prism] Host localization batch failed.', error))
  }

  private stopObserver(): void {
    this.addedWork?.abort()
    this.addedWork = undefined
    this.pendingAdded.clear()
    this.domSubscription?.unsubscribe()
    this.domSubscription = null
  }

  private clearDelayTimers(): void {
    if (this.delayTimer1 !== null) {
      clearTimeout(this.delayTimer1)
      this.delayTimer1 = null
    }
    if (this.delayTimer2 !== null) {
      clearTimeout(this.delayTimer2)
      this.delayTimer2 = null
    }
  }

  private recordConflict(node: Node, now: number): boolean {
    const rec = this.conflictMap.get(node) ?? { timestamps: [] }
    rec.timestamps = rec.timestamps.filter(ts => now - ts <= CONFLICT_WINDOW_MS)
    rec.timestamps.push(now)
    this.conflictMap.set(node, rec)

    if (rec.timestamps.length >= NODE_CONFLICT_THRESHOLD) {
      this.exemptNodes.add(node)
    }

    if (rec.timestamps.length >= 2) {
      this.globalConflictNodes.set(node, now)
      for (const [k, ts] of this.globalConflictNodes) {
        if (now - ts > CONFLICT_WINDOW_MS) {
          this.globalConflictNodes.delete(k)
        }
      }
      if (this.globalConflictNodes.size >= GLOBAL_CONFLICT_NODE_THRESHOLD) {
        this.yieldAndRollback('conflict-breaker')
        return true
      }
    }
    return false
  }

  private translateTextNode(node: Text): boolean {
    const raw = node.data
    // Observer delivery is asynchronous: a synchronous self-mutation flag alone
    // cannot suppress the records produced by the previous translation pass.
    if (raw === this.appliedTextValues.get(node)) return false
    const trimmed = raw.trim()
    if (trimmed.length === 0) return false
    const translated = Object.hasOwn(this.activeDictionary, trimmed) ? this.activeDictionary[trimmed] : undefined
    if (translated === undefined || translated === trimmed) return false

    if (!this.textSnapshots.has(node) || raw !== this.appliedTextValues.get(node)) {
      this.textSnapshots.set(node, raw)
      this.trackedTextNodes.add(node)
    }
    const lead = raw.slice(0, raw.indexOf(trimmed))
    const trail = raw.slice(raw.indexOf(trimmed) + trimmed.length)
    const nextVal = `${lead}${translated}${trail}`
    /* v8 ignore next -- translated string differs from raw unless identical */
    if (node.data !== nextVal) {
      node.data = nextVal
    }
    this.appliedTextValues.set(node, nextVal)
    return true
  }

  private translateElementAttrs(el: Element): number {
    let changed = 0
    for (const attr of TRANSLATABLE_ATTRS) {
      const val = el.getAttribute(attr)
      if (val === null) continue
      if (val === this.appliedAttrValues.get(el)?.get(attr)) continue
      const trimmed = val.trim()
      const translated = Object.hasOwn(this.activeDictionary, trimmed) ? this.activeDictionary[trimmed] : undefined
      if (translated === undefined || translated === trimmed) continue

      let snapMap = this.attrSnapshots.get(el)
      /* v8 ignore next -- attrSnapshots initialized once per element */
      if (snapMap === undefined) {
        snapMap = new Map()
        this.attrSnapshots.set(el, snapMap)
        this.trackedElements.add(el)
      }
      /* v8 ignore next -- preserves first snapshot across subsequent passes */
      if (!snapMap.has(attr) || val !== this.appliedAttrValues.get(el)?.get(attr)) {
        snapMap.set(attr, val)
      }

      let appliedMap = this.appliedAttrValues.get(el)
      /* v8 ignore next -- appliedAttrValues initialized once per element */
      if (appliedMap === undefined) {
        appliedMap = new Map()
        this.appliedAttrValues.set(el, appliedMap)
      }
      el.setAttribute(attr, translated)
      appliedMap.set(attr, translated)
      changed += 1
    }
    return changed
  }

  private restoreAll(): void {
    this.selfMutating = true
    try {
      for (const tn of this.trackedTextNodes) {
        this.releaseText(tn)
      }
      this.trackedTextNodes.clear()

      for (const el of this.trackedElements) {
        this.releaseElement(el)
      }
      this.trackedElements.clear()
    } finally {
      this.selfMutating = false
    }
  }

  /** Retire removed chrome so repeated menus/routes do not retain detached trees. */
  private releaseDetached(): void {
    for (const node of this.trackedTextNodes) if (!node.isConnected) this.releaseText(node)
    for (const node of this.trackedElements) if (!node.isConnected) this.releaseElement(node)
  }

  private releaseText(node: Text): void {
    const original = this.textSnapshots.get(node)
    if (original !== undefined && node.data === this.appliedTextValues.get(node)) node.data = original
    this.trackedTextNodes.delete(node)
    this.textSnapshots.delete(node); this.appliedTextValues.delete(node)
    this.globalConflictNodes.delete(node); this.conflictMap.delete(node); this.exemptNodes.delete(node)
  }

  private releaseElement(node: Element): void {
    for (const [attr, original] of this.attrSnapshots.get(node) ?? []) {
      if (node.getAttribute(attr) === this.appliedAttrValues.get(node)?.get(attr)) node.setAttribute(attr, original)
    }
    this.trackedElements.delete(node)
    this.attrSnapshots.delete(node); this.appliedAttrValues.delete(node)
    this.globalConflictNodes.delete(node); this.conflictMap.delete(node); this.exemptNodes.delete(node)
  }

  private isIgnoredContainer(el: Element): boolean {
    if (IGNORED_TAGS.has(el.tagName)) return true
    if (el.closest(
      `[data-assistant-markdown], [data-user-bubble], [data-message-bubble], [data-user-message], [data-testid="commentable-content"], [data-file-path], [data-ag-prism-root], [contenteditable], [data-reasoning-content], [data-variant="think"], [data-testid="reasoning-row"], .ag-prism-thought-translated, pre, code, svg, ${NATIVE_ASSISTANT_PROSE}`,
    ) !== null) {
      return true
    }
    return false
  }

  private resolveHostDictionary(hostLocale?: string): Readonly<Record<string, string>> | undefined {
    const docLocale = this.doc?.documentElement?.getAttribute('data-ag-cs-lang') ?? ''
    const navLanguage = typeof navigator !== 'undefined' ? navigator.language : ''
    const navPreferredLanguage = typeof navigator !== 'undefined' ? navigator.languages?.[0] ?? '' : ''
    const htmlLocale = this.doc?.documentElement?.lang ?? ''
    for (const candidate of [hostLocale, docLocale, navLanguage, navPreferredLanguage, htmlLocale]) {
      const normalized = candidate?.trim().toLowerCase().replace(/_/g, '-')
      if (!normalized || normalized === 'auto') continue
      if (normalized === 'zh' || normalized.startsWith('zh-')) return HOST_ZH_DICT
      if (normalized === 'tr' || normalized.startsWith('tr-')) return HOST_TR_DICT
      return undefined
    }
    return undefined
  }

  private hasExternalMarker(): boolean {
    const g = globalThis as Record<string, unknown>
    if (g.__agHostI18nExternal !== undefined || g.__antigravityChineseLoaded !== undefined) {
      return true
    }
    return this.doc?.querySelector('[data-host-i18n-external]') !== null
  }

  private hasExistingZhAnchors(doc: Document): boolean {
    const candidates = doc.querySelectorAll('[data-settings-trigger], [data-sidebar-new-session]')
    for (const el of candidates) {
      const txt = el.textContent.trim()
      /* v8 ignore next -- only true branch reaches anchor exit; false loops out */
      if (CHROME_ZH_ANCHORS.has(txt)) {
        const walker = doc.createTreeWalker(el, 4 /* SHOW_TEXT */)
        let ownTranslation = false
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const text = node as Text
          if (text.data.trim() && this.appliedTextValues.get(text) === text.data) ownTranslation = true
        }
        if (!ownTranslation) return true
      }
    }
    return false
  }
}
