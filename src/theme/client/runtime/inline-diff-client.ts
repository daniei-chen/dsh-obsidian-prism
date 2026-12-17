/**
 * Feature #19 — Clickable Inline Diff Preview Controller.
 * Preview a settled ToolRow's diff totals without taking over its disclosure,
 * file links or native DiffBlock. Older dedicated count/file chips also work.
 */

import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import {
  HUMAN_ERROR_LIMITS,
  projectHumanError,
  sanitizeHumanErrorText,
} from '../../shared/human-error.ts'
import { createAnimatedIconSvg } from './animated-icons.ts'
import { diffLabels } from './inline-diff-labels.ts'
import { createInlineDiffWindow } from './inline-diff-presentation.ts'
import diffStyle from '../styles/inline-diff.css?inline'
import { callPrismApi } from './prism-api.ts'

/** Single formatted line inside a rendered inline diff hunk. */
export interface InlineDiffLine {
  kind: 'hunk' | 'add' | 'del' | 'ctx'
  ln: string
  sign: string
  text: string
  clipped?: boolean
}

/** Response payload returned by `/prism-api/inline-diff`. */
export interface InlineDiffPayload {
  ok?: boolean | undefined
  mode?: 'git-diff' | 'new-file' | 'snapshot' | 'binary' | undefined
  source?: 'worktree' | 'staged' | 'last-commit' | 'snapshot' | 'untracked'
  fileName?: string | undefined
  filePath?: string | undefined
  additions?: number | undefined
  deletions?: number | undefined
  truncated?: boolean | undefined
  focused?: boolean | undefined
  cumulativeDiff?: boolean | undefined
  focusHunk?: number | undefined
  totalLines?: number | undefined
  lines?: InlineDiffLine[] | undefined
  error?: string | undefined
  reason?: string | undefined
}

/** Configuration options for {@link InlineDiffController}. */
export interface InlineDiffControllerConfig {
  enabled: boolean
  localeCode: PrismLocaleCode
  getWorkspaceRoot: () => string | undefined
  /** Current sidebar action; omission at construction or explicit undefined on update removes it. */
  onOpenInSidebar?: ((filePath: string) => void) | undefined
  doc?: Document | undefined
  win?: Window | undefined
}

const TOOL_ROW = '[data-variant="edit"], [data-variant="write"]'
const COUNT = '[data-testid="diff-line-count"]'
const FILE_LINK = 'button[class*="fileLink"]'
const NATIVE_TOTALS = '[data-disclosure-row] [class*="diffStat"]'
const LEGACY_FILE = '[data-produced-files-row] button[title]'
const CREATED_TOOL_RE = /^(?:write_file|write_to_file|create_file|create_new_file)$/i
const CREATED_ROW_RE = /(?:^|[\s\u3000:])(?:Created|Wrote)(?=[\s\u3000:]|$)|已创建|创建了|新建/i
const TRIGGER_SELECTOR = `${COUNT}, ${NATIVE_TOTALS}, ${LEGACY_FILE}, [data-disclosure-row] ${FILE_LINK}`
const EXCLUDED = [
  '[data-changed-files]', '[data-testid="changed-files-card"]', '[data-changes-review]',
  '[data-presented-files-row]', '[data-diff]', '[inert]', '[aria-hidden="true"]',
  '.ag-cs-inline-diff-card', '.ag-cs-diff-ctx-menu',
].join(',')

const PREFETCH_DELAY_MS = 110
const MAX_CLIENT_LRU = 32
const CACHE_TTL_MS = 15_000
const NEGATIVE_TTL_MS = 8_000
const REQUEST_TIMEOUT_MS = 5_500
const MAX_PENDING = 32
const DETERMINISTIC_FAILURE = /^(?:not_found|blocked(?:_\w+)?|outside_git_repo|invalid_uri|not_a_file|binary)$/
const focusHunkLabels: Record<PrismLocaleCode, string> = {
  'zh-CN': '本步',
  'zh-TW': '本步',
  en: 'This step',
  ja: 'このステップ',
  ko: '이 단계',
  es: 'Este paso',
  fr: 'Cette étape',
  de: 'Dieser Schritt',
  tr: 'Bu adım',
}
const cumulativeNoticeLabels: Record<PrismLocaleCode, string> = {
  'zh-CN': '工作区累计改动 (+{a} -{d}) · 单步精确对比请点右上角在侧栏打开',
  'zh-TW': '工作區累計改動 (+{a} -{d}) · 單步精確對比請點右上角在側欄開啟',
  en: 'Working-tree cumulative diff (+{a} -{d}) · click top-right to view exact step diff in Sidebar',
  ja: '作業ツリーの累積差分 (+{a} -{d}) · 単一ステップの正確な差分は右上からサイドバーで開けます',
  ko: '작업 트리 누적 변경 (+{a} -{d}) · 단계별 정확한 차이는 우측 상단에서 사이드바로 여세요',
  es: 'Diff acumulado del árbol (+{a} -{d}) · haz clic arriba a la derecha para ver el paso exacto',
  fr: 'Diff cumulé de l’espace (+{a} -{d}) · cliquez en haut à droite pour le diff exact',
  de: 'Kumulierter Arbeitsbaum-Diff (+{a} -{d}) · oben rechts für exakten Schritt-Diff öffnen',
  tr: 'Çalışma ağacı toplam diff’i (+{a} -{d}) · tam adım farkı için sağ üstten kenar çubuğunda açın',
}

function resolveAgainstWorkspaceRoot(rawPath: string, workspaceRoot: string | undefined): string {
  const trimmed = rawPath.trim()
  if (!trimmed || !workspaceRoot) return trimmed
  if (/^(?:[a-z]:[\\/]|\/|\\\\|file:\/\/)/i.test(trimmed)) return trimmed
  const cleanRel = trimmed.replace(/^(?:\.[\\/])+/, '')
  const root = workspaceRoot.replace(/[\\/]+$/, '')
  const useBackslash = /^[A-Za-z]:[\\/]|\\/.test(root)
  const sep = useBackslash ? '\\' : '/'
  const normalizedRel = useBackslash ? cleanRel.replaceAll('/', '\\') : cleanRel.replaceAll('\\', '/')
  return `${root}${sep}${normalizedRel}`
}

interface DiffTargetInfo {
  trigger: HTMLElement
  mountHost: HTMLElement
  filePath: string
  addCount?: number | undefined
  delCount?: number | undefined
  isCreated: boolean
}

function pickFocusHunk(payload: InlineDiffPayload, info: DiffTargetInfo): number {
  if (payload.mode !== 'git-diff') return -1
  const hunks: Array<{ idx: number; adds: number; dels: number }> = []
  let current: { idx: number; adds: number; dels: number } | null = null
  for (const line of payload.lines ?? []) {
    if (line.kind === 'hunk') {
      current = { idx: hunks.length, adds: 0, dels: 0 }
      hunks.push(current)
    } else {
      if (current === null) {
        current = { idx: 0, adds: 0, dels: 0 }
        hunks.push(current)
      }
      if (line.kind === 'add') current.adds += 1
      else if (line.kind === 'del') current.dels += 1
    }
  }
  const explicitFocus = payload.focusHunk
  if (typeof explicitFocus === 'number' && Number.isInteger(explicitFocus)
    && hunks.some(hunk => hunk.idx === explicitFocus)) return explicitFocus
  if (payload.cumulativeDiff !== true || hunks.length < 2) return -1
  const hintAdd = Math.max(0, info.addCount ?? 0)
  const hintDel = Math.max(0, info.delCount ?? 0)
  if (hintAdd === 0 && hintDel === 0) return -1
  let bestIdx = -1
  let bestScore = -Infinity
  for (const hunk of hunks) {
    let score = hintDel > 0
      ? (hunk.dels > 0 ? 10000 : 0) + (hintAdd > 0 && hunk.adds > 0 && hunk.dels > 0 ? 5000 : 0)
      : (hintAdd > 0 && hunk.adds > 0 && hunk.dels === 0 ? 4000 : 0)
    if (hunk.adds === hintAdd && hunk.dels === hintDel) score += 2000
    score -= Math.abs(hunk.adds - hintAdd) * 4 + Math.abs(hunk.dels - hintDel) * 6
    score -= hunk.idx * 0.5
    if (score > bestScore) {
      bestScore = score
      bestIdx = hunk.idx
    }
  }
  return bestIdx
}

function sameTarget(a: DiffTargetInfo, b: DiffTargetInfo | null): boolean {
  return b !== null && a.mountHost === b.mountHost && a.trigger === b.trigger && a.filePath === b.filePath
    && a.addCount === b.addCount && a.delCount === b.delCount && a.isCreated === b.isCreated
}

interface DiffWork {
  workspaceRoot: string | undefined
  requests: Map<string, { controller: AbortController; result: Promise<InlineDiffPayload | undefined> }>
}

function setFolded(hunk: HTMLElement, folded: boolean): void {
  hunk.dataset.folded = String(folded)
  hunk.querySelector('button')!.setAttribute('aria-expanded', String(!folded))
  hunk.querySelector<HTMLElement>('.ag-cs-inline-diff-lines')!.hidden = folded
}

interface MenuEntry {
  label: string
  run: () => void
}

/** Controller handling inline diff hover prefetch, cards, and context menus. */
export class InlineDiffController {
  private enabled = false
  private localeCode: PrismLocaleCode = 'en'
  private getWorkspaceRoot: () => string | undefined
  private onOpenInSidebar?: ((filePath: string) => void) | undefined
  private readonly doc: Document
  private readonly win: Window
  private attached = false
  private style?: HTMLStyleElement
  private readonly cache = new Map<string, { expires: number; payload: InlineDiffPayload }>()
  private readonly activeCards = new Map<HTMLElement, { card: HTMLElement; previewPath: string; info: DiffTargetInfo }>()
  private readonly loading = new Map<HTMLElement, DiffTargetInfo>()
  private work: DiffWork = { workspaceRoot: undefined, requests: new Map() }
  private hoverTimer: number | null = null
  private pendingTrigger: HTMLElement | null = null
  private ctxMenuEl: HTMLDivElement | null = null

  private readonly onPointerOver = (ev: MouseEvent): void => {
    /* v8 ignore next -- listener bound only while enabled */
    if (!this.enabled) return
    const info = this.resolveTarget(ev.target)
    if (!info) return
    const work = this.syncWorkspace()
    const current = this.activeCards.get(info.mountHost)
    if (current?.card.isConnected && sameTarget(info, current.info)) return
    if (this.pendingTrigger === info.trigger) return
    this.cancelPrefetch()
    this.pendingTrigger = info.trigger
    this.hoverTimer = this.win.setTimeout(() => {
      this.hoverTimer = null
      this.pendingTrigger = null
      if (this.isCurrentWork(work) && sameTarget(info, this.resolveTarget(info.trigger))) void this.fetchDiff(info)
    }, PREFETCH_DELAY_MS)
  }

  private readonly onPointerOut = (ev: MouseEvent): void => {
    if (!this.pendingTrigger) return
    const related = ev.relatedTarget
    if (related instanceof Node && this.pendingTrigger.contains(related)) return
    this.cancelPrefetch()
  }

  private readonly onClick = (ev: MouseEvent): void => {
    /* v8 ignore next -- listener bound only while enabled */
    if (!this.enabled || ev.defaultPrevented || ev.button !== 0 || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return
    this.onDismissMenu(ev)
    const info = this.resolveTarget(ev.target)
    if (!info) return
    this.cancelPrefetch()
    ev.preventDefault()
    ev.stopPropagation()
    void this.toggleCard(info)
  }

  private readonly onDismissMenu = (ev: Event): void => {
    if (!this.ctxMenuEl) return
    const target = ev.target
    if (target instanceof Node && this.ctxMenuEl.contains(target)) return
    this.closeContextMenu()
  }

  private readonly onContextMenu = (ev: MouseEvent): void => {
    this.closeContextMenu()
    if (ev.defaultPrevented || ev.shiftKey || this.win.getSelection()?.toString().trim()) return
    const info = this.resolveTarget(ev.target)
    if (!info || !info.trigger.matches(`${COUNT}, ${NATIVE_TOTALS}`)) return
    this.cancelPrefetch()
    const work = this.syncWorkspace()
    const path = resolveAgainstWorkspaceRoot(info.filePath, work.workspaceRoot)
    const current = this.activeCards.get(info.mountHost)
    const open = current?.card.isConnected && sameTarget(current.info, info)
    const labels = diffLabels[this.localeCode]
    const entries: MenuEntry[] = [
      { label: open ? labels.close : labels.open, run: () => { void this.toggleCard(info) } },
      { label: translatePrism(this.localeCode, 'diffCopyPath'), run: () => { void this.copyToClipboard(path) } },
    ]
    if (this.onOpenInSidebar) entries.push({ label: translatePrism(this.localeCode, 'diffOpenSidebar'), run: () => this.openSidebar(path) })
    ev.preventDefault()
    ev.stopPropagation()
    this.showMenu(ev.clientX, ev.clientY, entries, () => this.isCurrentWork(work) && sameTarget(info, this.resolveTarget(info.trigger)))
  }

  private readonly onKeyDown = (ev: KeyboardEvent): void => {
    const menu = this.ctxMenuEl
    if (!menu || ev.defaultPrevented || ev.isComposing) return
    if (ev.key === 'Escape' || ev.key === 'Tab') {
      if (ev.key === 'Escape') {
        ev.preventDefault()
        ev.stopPropagation()
      }
      this.closeContextMenu()
      return
    }
    if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
      const buttons = [...menu.querySelectorAll('button')]
      const index = buttons.findIndex(btn => btn === this.doc.activeElement)
      const offset = ev.key === 'ArrowUp' ? -1 : 1
      buttons[(index + offset + buttons.length) % buttons.length]?.focus({ preventScroll: true })
      ev.preventDefault()
      ev.stopPropagation()
    }
  }

  constructor(config: InlineDiffControllerConfig) {
    this.doc = config.doc ?? document
    this.win = config.win ?? window
    this.getWorkspaceRoot = config.getWorkspaceRoot
    this.onOpenInSidebar = config.onOpenInSidebar
    this.configure(config)
  }

  /**
   * Apply settings; disabling or changing workspace cancels pending previews.
   * Locale/callback updates and equivalent workspace getters preserve requests.
   * Explicit undefined retires the sidebar action in existing cards and menus.
   * @param config - Partial configuration update.
   */
  configure(config: Partial<InlineDiffControllerConfig>): void {
    if (config.localeCode) this.localeCode = config.localeCode
    if (config.getWorkspaceRoot) this.getWorkspaceRoot = config.getWorkspaceRoot
    const hadSidebar = this.onOpenInSidebar !== undefined
    if ('onOpenInSidebar' in config) this.onOpenInSidebar = config.onOpenInSidebar
    this.syncWorkspace()
    if (hadSidebar !== (this.onOpenInSidebar !== undefined)) {
      this.closeContextMenu()
      for (const { card, previewPath } of this.activeCards.values()) this.syncSidebarAction(card, previewPath)
    }
    if (typeof config.enabled === 'boolean') {
      this.enabled = config.enabled
      if (this.enabled) {
        this.attach()
      } else {
        this.destroy()
      }
    }
  }

  /** Attach delegated pointer, click, and keyboard listeners for diff cards. */
  attach(): void {
    if (!this.enabled || this.attached) return
    this.style = this.doc.createElement('style')
    this.style.dataset.prismInlineDiff = ''
    this.style.textContent = diffStyle
    this.doc.head.appendChild(this.style)
    this.doc.addEventListener('mouseover', this.onPointerOver, true)
    this.doc.addEventListener('mouseout', this.onPointerOut, true)
    this.doc.addEventListener('click', this.onClick, true)
    this.doc.addEventListener('contextmenu', this.onContextMenu, true)
    this.attached = true
  }

  /** Disable previews, abort owned HTTP requests, and remove cards and listeners. */
  destroy(): void {
    this.enabled = false
    this.cancelWork(this.work.workspaceRoot)
    if (!this.attached) return
    this.doc.removeEventListener('mouseover', this.onPointerOver, true)
    this.doc.removeEventListener('mouseout', this.onPointerOut, true)
    this.doc.removeEventListener('click', this.onClick, true)
    this.doc.removeEventListener('contextmenu', this.onContextMenu, true)
    this.style?.remove()
    this.style = undefined
    this.attached = false
  }

  private cancelWork(workspaceRoot: string | undefined): void {
    const previous = this.work
    this.work = { workspaceRoot, requests: new Map() }
    this.cancelPrefetch()
    this.closeContextMenu()
    this.cache.clear()
    for (const host of this.activeCards.keys()) this.removeCard(host)
    for (const info of this.loading.values()) this.clearLoading(info)
    const requests = [...previous.requests.values()]
    previous.requests.clear()
    for (const request of requests) request.controller.abort()
  }

  private syncWorkspace(): DiffWork {
    const workspaceRoot = this.getWorkspaceRoot()
    if (workspaceRoot !== this.work.workspaceRoot) this.cancelWork(workspaceRoot)
    return this.work
  }

  private cancelPrefetch(): void {
    if (this.hoverTimer !== null) {
      this.win.clearTimeout(this.hoverTimer)
      this.hoverTimer = null
    }
    this.pendingTrigger = null
  }

  private resolveTarget(target: EventTarget | null): DiffTargetInfo | null {
    if (!(target instanceof Element) || !target.isConnected) return null
    const trigger = target.closest<HTMLElement>(TRIGGER_SELECTOR)
    if (!trigger || target.closest(EXCLUDED)) return null
    const tool = trigger.closest<HTMLElement>(TOOL_ROW)
    const legacy = trigger.closest<HTMLElement>('[data-produced-files-row]')
    const parent = trigger.parentElement
    const host = legacy ?? tool ?? (parent === this.doc.body ? trigger : parent)
    if (!host) return null
    const mountHost = host.closest<HTMLElement>('button') ?? host
    if (trigger.matches(LEGACY_FILE)) {
      const filePath = trigger.title.trim()
      const isCreated = [trigger, host, legacy].some(
        element => element?.getAttribute('data-ag-diff-created') === '1',
      )
      return filePath ? { trigger, mountHost, filePath, isCreated } : null
    }

    // ToolRow's path opens a native preview. A patch with multiple targets or
    // a move has fileTargetLinks and one aggregate total, never a per-file hint.
    const disclosure = trigger.closest<HTMLElement>('[data-disclosure-row]')
    const native = trigger.matches(NATIVE_TOTALS)
    if (native && !tool) return null
    if (tool) {
      if (tool.dataset.state && tool.dataset.state !== 'ok') return null
      if (tool.querySelector('[class*="fileTargetLink"], [class*="fileLinks"]')) return null
      if (trigger.matches(FILE_LINK) && (tool.hasAttribute('data-tool') || tool.hasAttribute('data-state')
        || disclosure?.hasAttribute('role') || disclosure?.querySelector(`${NATIVE_TOTALS}, ${COUNT}`))) return null
    } else if (!trigger.matches(COUNT)) return null

    const scope = disclosure ?? host
    const path = trigger.dataset.filePath ?? host.dataset.filePath
      ?? scope.querySelector<HTMLElement>('[data-file-path]')?.dataset.filePath
      ?? scope.querySelector(`[data-testid="tool-file-path"], ${FILE_LINK}`)?.textContent
      ?? (!native ? scope.querySelector('code')?.textContent : undefined)
    const filePath = path?.trim()
    // The visible summary can abbreviate the user's home. Never resolve that
    // abbreviation as a literal folder under the current session's cwd.
    if (!filePath || /^~(?:[\\/]|$)/.test(filePath) || /[\r\n]/.test(filePath)) return null
    const counts = trigger.matches(FILE_LINK) ? '' : trigger.textContent
    const add = /\+(\d+)/.exec(counts)
    const del = /[-−](\d+)/.exec(counts)
    const addCount = add ? Number(add[1]) : undefined
    const delCount = del ? Number(del[1]) : undefined
    const explicitCreated = [trigger, host, tool, scope].some(
      element => element?.getAttribute('data-ag-diff-created') === '1',
    )
    const createdTool = [tool, scope, host].some((element) => {
      const toolName = element?.dataset.tool ?? element?.dataset.toolName ?? ''
      return CREATED_TOOL_RE.test(toolName)
    })
    const zeroOrAbsentDeletion = delCount === undefined || delCount === 0
    const createdRow = zeroOrAbsentDeletion
      && CREATED_ROW_RE.test(`${tool?.textContent ?? ''}\n${host.textContent ?? ''}`)
    const isCreated = explicitCreated || createdTool || createdRow
    if (native && !isCreated && (!add || !del)) return null
    return { trigger, mountHost, filePath, addCount, delCount, isCreated }
  }

  private async fetchDiff(info: DiffTargetInfo): Promise<InlineDiffPayload | undefined> {
    if (!this.enabled) return undefined
    const work = this.syncWorkspace()
    const workspaceRoot = work.workspaceRoot
    const resolvedUri = resolveAgainstWorkspaceRoot(info.filePath, workspaceRoot)
    const key = `${workspaceRoot ?? ''}::${resolvedUri}::${info.addCount ?? ''}::${info.delCount ?? ''}::${info.isCreated ? '1' : '0'}`
    const cached = this.cache.get(key)
    if (cached) {
      this.cache.delete(key)
      if (Date.now() < cached.expires) {
        this.cache.set(key, cached)
        return cached.payload
      }
    }

    const pending = work.requests.get(key)
    if (pending) return pending.result
    if (work.requests.size >= MAX_PENDING) {
      return { ok: false, error: 'busy', filePath: resolvedUri }
    }
    const controller = new AbortController()
    // Abort alone cannot settle an already pending response.json(). Retire
    // the slot at the deadline even if the transport ignores cancellation.
    const aborted = new Promise<InlineDiffPayload | undefined>((resolve) => {
      controller.signal.addEventListener('abort', () => resolve(this.isCurrentWork(work)
        ? { ok: false, error: 'timeout', filePath: resolvedUri } : undefined), { once: true })
    })
    const deadline = this.win.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    controller.signal.addEventListener('abort', () => this.win.clearTimeout(deadline), { once: true })
    const result = Promise.race([this.requestDiff(info, resolvedUri, work, key, controller), aborted]).finally(() => {
      this.win.clearTimeout(deadline)
      if (work.requests.get(key)?.controller === controller) work.requests.delete(key)
    })
    work.requests.set(key, { controller, result })
    return result
  }

  private async requestDiff(
    info: DiffTargetInfo,
    resolvedUri: string,
    work: DiffWork,
    key: string,
    controller: AbortController,
  ): Promise<InlineDiffPayload | undefined> {
    try {
      const hints: { additions?: number; deletions?: number; isCreated?: boolean } = {}
      if (info.isCreated) {
        hints.additions = info.addCount ?? 0
        hints.deletions = info.delCount ?? 0
        hints.isCreated = true
      } else {
        if (info.addCount !== undefined) hints.additions = info.addCount
        if (info.delCount !== undefined) hints.deletions = info.delCount
      }
      const payload = await callPrismApi<InlineDiffPayload>('/prism-api/inline-diff', {
        method: 'POST',
        body: {
          uri: resolvedUri,
          hints,
        },
        signal: controller.signal,
        doc: this.doc,
      })
      if (controller.signal.aborted || !this.isCurrentWork(work)) return undefined
      // The reader normally returns only a basename for display. Keep the
      // original directory for Copy Path and the optional Omni handoff.
      const enriched = { ...payload, filePath: payload.filePath ?? resolvedUri }
      const negative = payload.mode === 'binary' || (payload.ok === false
        && DETERMINISTIC_FAILURE.test(payload.error || payload.reason || ''))
      if (!negative && payload.ok !== true) return enriched
      if (this.cache.size >= MAX_CLIENT_LRU) {
        const oldest = this.cache.keys().next().value
        /* v8 ignore next -- non-empty LRU cache always yields first key */
        if (oldest !== undefined) this.cache.delete(oldest)
      }
      this.cache.set(key, { payload: enriched, expires: Date.now() + (negative ? NEGATIVE_TTL_MS : CACHE_TTL_MS) })
      return enriched
    } catch (error) {
      if (controller.signal.aborted || !this.isCurrentWork(work)) return undefined
      return {
        ok: false,
        filePath: resolvedUri,
        error: error instanceof Error ? error.message : 'Failed to load diff',
      }
    }
  }

  private isCurrentWork(work: DiffWork): boolean {
    return this.enabled && this.work === work && work.workspaceRoot === this.getWorkspaceRoot()
  }

  private removeCard(mountHost: HTMLElement): void {
    const entry = this.activeCards.get(mountHost)
    if (!entry) return
    entry.card.remove()
    entry.info.trigger.removeAttribute('data-ag-inline-diff-open')
    this.activeCards.delete(mountHost)
    this.closeContextMenu()
  }

  private clearLoading(info: DiffTargetInfo): void {
    if (this.loading.get(info.mountHost) !== info) return
    info.trigger.removeAttribute('data-prism-diff-loading')
    this.loading.delete(info.mountHost)
  }

  private async toggleCard(info: DiffTargetInfo): Promise<void> {
    const work = this.syncWorkspace()
    for (const [host, entry] of this.activeCards) {
      if (!host.isConnected || !entry.card.isConnected || !entry.info.trigger.isConnected) this.removeCard(host)
    }
    const previous = this.loading.get(info.mountHost)
    if (previous) this.clearLoading(previous)
    const existing = this.activeCards.get(info.mountHost)
    if (existing) {
      this.removeCard(info.mountHost)
      if (sameTarget(info, existing.info)) return
    }
    this.loading.set(info.mountHost, info)
    info.trigger.setAttribute('data-prism-diff-loading', '')
    const payload = await this.fetchDiff(info)
    if (this.loading.get(info.mountHost) !== info) return
    this.clearLoading(info)
    if (!payload || !this.isCurrentWork(work)
      || !sameTarget(info, this.resolveTarget(info.trigger))) return
    const card = this.renderCard(payload, info.mountHost, info)
    info.mountHost.insertAdjacentElement('afterend', card)
    info.trigger.setAttribute('data-ag-inline-diff-open', '1')
    this.activeCards.set(info.mountHost, { card, previewPath: payload.filePath ?? '', info })
  }

  private renderCard(payload: InlineDiffPayload, mountHost: HTMLElement, info: DiffTargetInfo): HTMLElement {
    /* v8 ignore next -- fetchDiff always populates filePath */
    const filePath = payload.filePath ?? ''
    const statusAttr = payload.ok === false
      ? (payload.reason ?? 'error')
      : (payload.mode ?? 'git-diff')

    const card = this.doc.createElement('div')
    card.className = 'ag-cs-inline-diff-box ag-cs-inline-diff-card'
    card.setAttribute('data-ag-cs-inline-diff', '1')
    card.setAttribute('data-testid', 'prism-inline-diff-card')
    card.setAttribute('data-diff-status', statusAttr)
    card.setAttribute('translate', 'no')
    if (payload.source) card.dataset.diffSource = payload.source
    const cumulative = payload.mode === 'git-diff' && payload.cumulativeDiff === true
    if (cumulative) card.dataset.agDiffCumulative = '1'
    if (typeof payload.totalLines === 'number' && Number.isFinite(payload.totalLines)) {
      card.dataset.diffTotalLines = String(payload.totalLines)
    }

    const header = this.doc.createElement('div')
    header.className = 'ag-cs-inline-diff-header'

    const identity = this.doc.createElement('div')
    identity.className = 'ag-cs-inline-diff-identity'
    const title = this.doc.createElement('span')
    title.className = 'ag-cs-inline-diff-path'
    title.textContent = payload.fileName ?? filePath
    title.title = filePath
    identity.appendChild(title)

    const stats = this.doc.createElement('span')
    stats.className = 'ag-cs-inline-diff-stats'
    const adds = payload.additions ?? 0
    const dels = payload.deletions ?? 0
    const add = this.doc.createElement('span')
    add.dataset.agDiffStat = adds ? 'add' : 'zero'
    add.textContent = `+${adds}`
    const del = this.doc.createElement('span')
    del.dataset.agDiffStat = dels ? 'del' : 'zero'
    del.textContent = `-${dels}`
    stats.append(add, ' ', del)
    if (payload.additions !== undefined || payload.deletions !== undefined) identity.appendChild(stats)
    header.appendChild(identity)

    const actions = this.doc.createElement('div')
    actions.className = 'ag-cs-inline-diff-actions'

    if (this.onOpenInSidebar !== undefined) actions.appendChild(this.createSidebarAction(filePath))

    const copyBtn = this.doc.createElement('button')
    copyBtn.type = 'button'
    copyBtn.className = 'ag-cs-inline-diff-btn'
    const copyIcon = createAnimatedIconSvg(this.doc, 'copy-check', { size: 12 })
    /* v8 ignore next -- copy-check is always valid */
    if (copyIcon !== null) copyBtn.appendChild(copyIcon)
    copyBtn.appendChild(this.doc.createTextNode(translatePrism(this.localeCode, 'diffCopyPath')))
    copyBtn.addEventListener('click', () => {
      void this.copyToClipboard(filePath)
    })
    actions.appendChild(copyBtn)

    const expandBtn = this.doc.createElement('button')
    expandBtn.type = 'button'
    expandBtn.className = 'ag-cs-inline-diff-btn'
    expandBtn.textContent = '540px'
    expandBtn.setAttribute('aria-expanded', 'false')
    expandBtn.addEventListener('click', () => {
      const expanded = card.getAttribute('data-expanded') === 'true'
      card.setAttribute('data-expanded', expanded ? 'false' : 'true')
      expandBtn.setAttribute('aria-expanded', String(!expanded))
      expandBtn.textContent = expanded ? '540px' : '360px'
    })
    actions.appendChild(expandBtn)

    const closeBtn = this.doc.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = 'ag-cs-inline-diff-btn'
    const closeIcon = createAnimatedIconSvg(this.doc, 'x-close', { size: 12 })
    /* v8 ignore next -- x-close is always valid */
    if (closeIcon !== null) closeBtn.appendChild(closeIcon)
    closeBtn.setAttribute('aria-label', translatePrism(this.localeCode, 'omniClosePane'))
    closeBtn.addEventListener('click', () => {
      if (this.activeCards.get(mountHost)?.card === card) this.removeCard(mountHost)
    })
    actions.appendChild(closeBtn)

    header.appendChild(actions)
    card.appendChild(header)

    const body = this.doc.createElement('div')
    body.className = 'ag-cs-inline-diff-body'

    const noticeText = this.resolveStatusNotice(payload)
    if (noticeText) {
      const notice = this.doc.createElement('div')
      notice.className = 'ag-cs-inline-diff-notice'
      notice.setAttribute('role', 'status')
      if (cumulative) notice.dataset.agDiffCumulative = '1'
      const errorCode = this.resolveStatusErrorCode(payload)
      if (errorCode) notice.setAttribute('data-error-code', errorCode)
      notice.textContent = noticeText
      body.appendChild(notice)
    }

    const lines = payload.lines ?? []
    const content = this.doc.createElement('div')
    content.className = 'ag-cs-inline-diff-content'
    body.appendChild(content)
    let expanded = false

    const createHunkBox = (headerText: string, index: number): HTMLDivElement => {
      let currentHunkFocused = false
      const hunkWrap = this.doc.createElement('div')
      hunkWrap.className = 'ag-cs-inline-diff-hunk'
      const focused = focusHunk >= 0 && index === focusHunk
      currentHunkFocused = focused
      if (focused) {
        hunkWrap.dataset.agDiffFocus = '1'
        hunkWrap.classList.add('ag-cs-inline-diff-hunk-focused')
      }

      const hunkHeader = this.doc.createElement('button')
      hunkHeader.type = 'button'
      hunkHeader.className = 'ag-cs-inline-diff-hunk-header'
      const hunkLabel = this.doc.createElement('span')
      hunkLabel.className = 'ag-cs-inline-diff-hunk-label'
      hunkLabel.textContent = headerText
      hunkHeader.appendChild(hunkLabel)
      if (focused) {
        hunkHeader.dataset.agDiffFocus = '1'
        const badge = this.doc.createElement('span')
        badge.className = 'ag-cs-inline-diff-focus-badge ag-cs-inline-diff-step-tag'
        badge.dataset.agDiffFocusBadge = '1'
        badge.textContent = focusHunkLabels[this.localeCode]
        hunkHeader.appendChild(badge)
      }
      hunkHeader.setAttribute('aria-expanded', 'true')

      const linesBox = this.doc.createElement('div')
      linesBox.className = 'ag-cs-inline-diff-lines'
      hunkHeader.addEventListener('click', () => {
        setFolded(hunkWrap, !linesBox.hidden)
      })
      hunkWrap.append(hunkHeader, linesBox)
      content.appendChild(hunkWrap)
      return linesBox
    }

    const focusHunk = pickFocusHunk(payload, info)
    const renderLines = (): void => {
      const view = createInlineDiffWindow(lines, expanded, payload.totalLines)
      content.replaceChildren()
      content.dataset.diffPreview = expanded ? 'all' : 'bounded'
      let currentLinesBox: HTMLDivElement | null = null
      let hunkIndex = 0

      for (const line of view.lines) {
        if (line.kind === 'hunk') {
          currentLinesBox = createHunkBox(line.text, hunkIndex)
          hunkIndex += 1
          continue
        }
        if (currentLinesBox === null) {
          currentLinesBox = createHunkBox(filePath, hunkIndex)
          hunkIndex += 1
        }
        const row = this.doc.createElement('div')
        row.className = `ag-cs-inline-diff-line ag-cs-inline-diff-${line.kind}`
        if (hunkIndex - 1 === focusHunk) row.dataset.agDiffFocus = '1'

        const ln = this.doc.createElement('span')
        ln.className = 'ag-cs-inline-diff-ln'
        ln.textContent = line.ln
        row.appendChild(ln)

        const code = this.doc.createElement('span')
        code.className = 'ag-cs-inline-diff-code'
        code.textContent = `${line.sign}${line.text}`
        row.appendChild(code)
        if (line.clipped) {
          const tag = this.doc.createElement('span')
          tag.className = 'ag-cs-inline-diff-wrap-tag'
          tag.textContent = diffLabels[this.localeCode].clipped
          row.appendChild(tag)
        }

        currentLinesBox.appendChild(row)
      }

      if (view.canShowMore) {
        const more = this.doc.createElement('button')
        more.type = 'button'
        more.className = 'ag-cs-inline-diff-btn ag-cs-inline-diff-more-btn'
        more.dataset.prismDiffShowAll = ''
        more.textContent = diffLabels[this.localeCode].moreLines
          .replaceAll('{n}', String(view.hiddenDelivered))
        more.addEventListener('click', () => {
          expanded = true
          renderLines()
        })
        content.appendChild(more)
      }
    }

    renderLines()
    card.appendChild(body)
    card.addEventListener('contextmenu', (ev) => {
      if (!card.isConnected || ev.defaultPrevented || ev.shiftKey || this.win.getSelection()?.toString().trim()) return
      ev.preventDefault()
      ev.stopPropagation()
      this.openCardContextMenu(ev.clientX, ev.clientY, card, payload)
    })

    return card
  }

  private resolveStatusNotice(payload: InlineDiffPayload): string | null {
    const labels = diffLabels[this.localeCode]
    if (payload.mode === 'binary') return this.onOpenInSidebar ? translatePrism(this.localeCode, 'diffBinaryNotice') : labels.binary
    if (payload.ok === false) {
      if (payload.reason === 'no-changes') return translatePrism(this.localeCode, 'diffEmptyNotice')
      const code = payload.error || payload.reason
      if (code === 'blocked_sensitive') return labels.protected
      if (code === 'busy' || code === 'timeout') return labels[code]
      const projected = projectHumanError(payload, this.localeCode)
      const humanError = (payload as unknown as Record<string, unknown>).humanError
      const hasStructuredPayload = (humanError !== undefined && humanError !== null)
        || (!payload.error && projected.code !== 'unknown_error')
      if (hasStructuredPayload && projected.message) return projected.message
      const raw = payload.error ?? 'Diff unavailable'
      return sanitizeHumanErrorText(raw, HUMAN_ERROR_LIMITS.why) || 'Diff unavailable'
    }
    const source = payload.source ?? (payload.mode === 'snapshot' ? 'snapshot' : payload.mode === 'new-file' ? 'untracked' : undefined)
    const notices: string[] = []
    if (source === 'untracked') notices.push(translatePrism(this.localeCode, 'diffUntrackedNotice'))
    else if (source) notices.push(labels[source])
    if (payload.mode === 'git-diff' && payload.cumulativeDiff === true) {
      notices.push(cumulativeNoticeLabels[this.localeCode]
        .replaceAll('{a}', String(payload.additions ?? 0))
        .replaceAll('{d}', String(payload.deletions ?? 0)))
    }
    if (payload.truncated) notices.push(this.onOpenInSidebar ? translatePrism(this.localeCode, 'diffLargeNotice') : labels.limited)
    return notices.join(' · ') || null
  }

  private resolveStatusErrorCode(payload: InlineDiffPayload): string | null {
    if (payload.ok !== false || payload.reason === 'no-changes') return null
    const raw = payload.error || payload.reason || ''
    if (/^(?:not_found|blocked(?:_[a-z0-9_-]+)?|outside_git_repo|invalid_uri|not_a_file|binary|read_failed|access_denied|busy)$/i.test(raw)) {
      return raw
    }
    const projected = projectHumanError(payload, this.localeCode)
    return projected.code === 'unknown_error' ? null : projected.code
  }

  private openCardContextMenu(
    x: number,
    y: number,
    card: HTMLElement,
    payload: InlineDiffPayload,
  ): void {
    /* v8 ignore next -- fetchDiff always populates filePath */
    const filePath = payload.filePath ?? ''
    const entries: MenuEntry[] = [
      {
        label: translatePrism(this.localeCode, 'diffCopyText'),
        run: () => {
          const text = (payload.lines ?? [])
            .map(l => l.kind === 'hunk' ? l.text : `${l.sign}${l.text}`)
            .join('\n')
          void this.copyToClipboard(text)
        },
      },
      {
        label: translatePrism(this.localeCode, 'diffCopyPath'),
        run: () => {
          void this.copyToClipboard(filePath)
        },
      },
      ...(this.onOpenInSidebar === undefined ? [] : [{
        label: translatePrism(this.localeCode, 'diffOpenSidebar'),
        run: () => { this.openSidebar(filePath) },
      }]),
      {
        label: translatePrism(this.localeCode, 'diffExpandAll'),
        run: () => card.querySelectorAll<HTMLElement>('.ag-cs-inline-diff-hunk').forEach(h => setFolded(h, false)),
      },
      {
        label: translatePrism(this.localeCode, 'diffFoldAll'),
        run: () => card.querySelectorAll<HTMLElement>('.ag-cs-inline-diff-hunk').forEach(h => setFolded(h, true)),
      },
    ]

    this.showMenu(x, y, entries, () => card.isConnected)
  }

  private showMenu(x: number, y: number, entries: MenuEntry[], isCurrent: () => boolean): void {
    this.closeContextMenu()
    const menu = this.doc.createElement('div')
    menu.className = 'ag-cs-diff-ctx-menu'
    menu.setAttribute('role', 'menu')
    for (const entry of entries) {
      const btn = this.doc.createElement('button')
      btn.type = 'button'
      btn.setAttribute('role', 'menuitem')
      btn.className = 'ag-cs-ctx-menu-item'
      btn.textContent = entry.label
      btn.addEventListener('click', (ev) => {
        ev.preventDefault()
        ev.stopPropagation()
        if (this.ctxMenuEl !== menu) return
        this.closeContextMenu()
        if (isCurrent()) entry.run()
      })
      menu.appendChild(btn)
    }

    this.doc.body.appendChild(menu)
    menu.style.left = `${Math.max(8, Math.min(x, (this.win.innerWidth || 1024) - (menu.offsetWidth || 202) - 8))}px`
    menu.style.top = `${Math.max(8, Math.min(y, (this.win.innerHeight || 768) - (menu.offsetHeight || 182) - 8))}px`
    this.ctxMenuEl = menu
    this.doc.addEventListener('pointerdown', this.onDismissMenu, true)
    this.doc.addEventListener('keydown', this.onKeyDown, true)
    this.win.addEventListener('scroll', this.onDismissMenu, true)
    this.win.addEventListener('resize', this.onDismissMenu)
    this.win.addEventListener('blur', this.onDismissMenu)
    menu.querySelector('button')?.focus({ preventScroll: true })
  }

  private openSidebar(filePath: string): void {
    if (this.enabled) this.onOpenInSidebar?.(filePath)
  }

  private createSidebarAction(filePath: string): HTMLButtonElement {
    const button = this.doc.createElement('button')
    button.type = 'button'
    button.className = 'ag-cs-inline-diff-btn'
    button.setAttribute('data-prism-diff-open-sidebar', '')
    button.textContent = translatePrism(this.localeCode, 'diffOpenSidebar')
    button.addEventListener('click', () => {
      if (button.isConnected) this.openSidebar(filePath)
    })
    return button
  }

  private syncSidebarAction(card: HTMLElement, filePath: string): void {
    const existing = card.querySelector('[data-prism-diff-open-sidebar]')
    if (this.onOpenInSidebar === undefined) {
      existing?.remove()
    } else if (existing === null) {
      card.querySelector('.ag-cs-inline-diff-actions')?.prepend(this.createSidebarAction(filePath))
    }
  }

  private async copyToClipboard(text: string): Promise<void> {
    if (!text) return
    try {
      await this.win.navigator.clipboard.writeText(text)
    } catch {
      /* ignore clipboard error in restricted env */
    }
  }

  private closeContextMenu(): void {
    if (this.ctxMenuEl) {
      this.doc.removeEventListener('pointerdown', this.onDismissMenu, true)
      this.doc.removeEventListener('keydown', this.onKeyDown, true)
      this.win.removeEventListener('scroll', this.onDismissMenu, true)
      this.win.removeEventListener('resize', this.onDismissMenu)
      this.win.removeEventListener('blur', this.onDismissMenu)
      this.ctxMenuEl.remove()
      this.ctxMenuEl = null
    }
  }
}
