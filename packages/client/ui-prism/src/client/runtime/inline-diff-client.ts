/**
 * Feature #19 — Clickable Inline Diff Preview Controller.
 * Enhances `[data-testid="diff-line-count"]`, `[data-variant="edit"|"write"]`,
 * and `[data-produced-files-row] button[title]` with hover prefetch (110ms),
 * client-side 32-entry LRU, hunk rendering, and `.ag-cs-diff-ctx-menu`.
 */

import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import { createAnimatedIconSvg } from './animated-icons.ts'
import { callPrismApi } from './prism-api.ts'

/** Single formatted line inside a rendered inline diff hunk. */
export interface InlineDiffLine {
  kind: 'hunk' | 'add' | 'del' | 'ctx'
  ln: string
  sign: string
  text: string
}

/** Response payload returned by `/prism-api/inline-diff`. */
export interface InlineDiffPayload {
  ok?: boolean | undefined
  mode?: 'git-diff' | 'new-file' | 'snapshot' | 'binary' | undefined
  fileName?: string | undefined
  filePath?: string | undefined
  additions?: number | undefined
  deletions?: number | undefined
  truncated?: boolean | undefined
  focused?: boolean | undefined
  lines?: InlineDiffLine[] | undefined
  error?: string | undefined
  reason?: string | undefined
}

/** Configuration options for {@link InlineDiffController}. */
export interface InlineDiffControllerConfig {
  enabled: boolean
  localeCode: PrismLocaleCode
  getWorkspaceRoot: () => string | undefined
  onOpenInSidebar?: ((filePath: string) => void) | undefined
  doc?: Document | undefined
  win?: Window | undefined
}

const TRIGGER_SELECTOR = [
  '[data-testid="diff-line-count"]',
  '[data-variant="edit"]',
  '[data-variant="write"]',
  '[data-produced-files-row] button[title]',
].join(',')

const PREFETCH_DELAY_MS = 110
const MAX_CLIENT_LRU = 32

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
  private readonly cache = new Map<string, InlineDiffPayload>()
  private readonly activeCards = new Map<HTMLElement, { card: HTMLElement; filePath: string; trigger: HTMLElement }>()
  private readonly hostSeq = new WeakMap<HTMLElement, number>()
  private hoverTimer: number | null = null
  private pendingTrigger: HTMLElement | null = null
  private ctxMenuEl: HTMLDivElement | null = null

  private readonly onPointerOver = (ev: MouseEvent): void => {
    /* v8 ignore next -- listener bound only while enabled */
    if (!this.enabled) return
    const info = this.resolveTarget(ev.target)
    if (!info) return
    if (this.pendingTrigger === info.trigger) return
    this.cancelPrefetch()
    this.pendingTrigger = info.trigger
    this.hoverTimer = this.win.setTimeout(() => {
      this.hoverTimer = null
      this.pendingTrigger = null
      void this.fetchDiff(info)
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
    if (!this.enabled) return
    const target = ev.target
    if (target instanceof Element && target.closest('.ag-cs-inline-diff-card')) return
    const info = this.resolveTarget(target)
    if (!info) return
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

  private readonly onKeyDown = (ev: KeyboardEvent): void => {
    if (ev.key === 'Escape') {
      this.closeContextMenu()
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
   * Apply configuration updates and toggle controller attachment.
   * @param config - Partial configuration update.
   */
  configure(config: Partial<InlineDiffControllerConfig>): void {
    if (config.localeCode) this.localeCode = config.localeCode
    if (config.getWorkspaceRoot) this.getWorkspaceRoot = config.getWorkspaceRoot
    if (config.onOpenInSidebar) this.onOpenInSidebar = config.onOpenInSidebar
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
    this.doc.addEventListener('mouseover', this.onPointerOver, true)
    this.doc.addEventListener('mouseout', this.onPointerOut, true)
    this.doc.addEventListener('click', this.onClick, true)
    this.doc.addEventListener('pointerdown', this.onDismissMenu, true)
    this.doc.addEventListener('keydown', this.onKeyDown, true)
    this.attached = true
  }

  /** Cancel pending prefetches, remove mounted cards, and detach listeners. */
  destroy(): void {
    this.cancelPrefetch()
    this.closeContextMenu()
    for (const entry of this.activeCards.values()) {
      entry.card.remove()
    }
    this.activeCards.clear()
    if (!this.attached) return
    this.doc.removeEventListener('mouseover', this.onPointerOver, true)
    this.doc.removeEventListener('mouseout', this.onPointerOut, true)
    this.doc.removeEventListener('click', this.onClick, true)
    this.doc.removeEventListener('pointerdown', this.onDismissMenu, true)
    this.doc.removeEventListener('keydown', this.onKeyDown, true)
    this.attached = false
  }

  private cancelPrefetch(): void {
    if (this.hoverTimer !== null) {
      this.win.clearTimeout(this.hoverTimer)
      this.hoverTimer = null
    }
    this.pendingTrigger = null
  }

  private resolveTarget(target: EventTarget | null): DiffTargetInfo | null {
    if (!(target instanceof Element)) return null
    const trigger = target.closest<HTMLElement>(TRIGGER_SELECTOR)
    if (!trigger) return null

    const rawHost =
      trigger.closest<HTMLElement>('[data-produced-files-row]')
      ?? trigger.closest<HTMLElement>('[data-variant]')
      ?? trigger.parentElement
    /* v8 ignore next -- trigger captured on document always has parentElement */
    const resolvedHost = rawHost ?? trigger
    const rowHost = resolvedHost.closest<HTMLElement>('button') ?? resolvedHost

    const filePath = this.extractFilePath(trigger, rowHost)
    if (!filePath) return null

    const countsText = trigger.textContent || rowHost.textContent
    const addMatch = countsText.match(/\+(\d+)/)
    const delMatch = countsText.match(/(?:^|\s)-(\d+)/)

    return {
      trigger,
      mountHost: rowHost,
      filePath,
      addCount: addMatch?.[1] !== undefined ? Number.parseInt(addMatch[1], 10) : undefined,
      delCount: delMatch?.[1] !== undefined ? Number.parseInt(delMatch[1], 10) : undefined,
    }
  }

  private extractFilePath(trigger: HTMLElement, rowHost: HTMLElement): string {
    const direct =
      trigger.getAttribute('data-file-path')
      ?? trigger.getAttribute('title')
      ?? rowHost.getAttribute('data-file-path')
      ?? rowHost.querySelector<HTMLElement>('[data-file-path]')?.getAttribute('data-file-path')
      ?? rowHost.querySelector<HTMLElement>('[title]')?.getAttribute('title')
    if (direct && direct.trim().length > 0) return direct.trim()

    const pathEl = rowHost.querySelector<HTMLElement>(
      '[data-testid="tool-file-path"], button[class*="fileLink"], [class*="summary"], code',
    )
    const raw = pathEl ? pathEl.textContent.trim() : ''
    return raw
  }

  private async fetchDiff(info: DiffTargetInfo): Promise<InlineDiffPayload> {
    const workspaceRoot = this.getWorkspaceRoot()
    const resolvedUri = resolveAgainstWorkspaceRoot(info.filePath, workspaceRoot)
    const key = `${workspaceRoot ?? ''}::${resolvedUri}::${info.addCount ?? ''}::${info.delCount ?? ''}`
    const cached = this.cache.get(key)
    if (cached) {
      this.cache.delete(key)
      this.cache.set(key, cached)
      return cached
    }

    try {
      const hints: { additions?: number; deletions?: number } = {}
      if (info.addCount !== undefined) hints.additions = info.addCount
      if (info.delCount !== undefined) hints.deletions = info.delCount
      const payload = await callPrismApi<InlineDiffPayload>('/prism-api/inline-diff', {
        method: 'POST',
        body: {
          uri: resolvedUri,
          hints,
        },
        doc: this.doc,
      })
      if (this.cache.size >= MAX_CLIENT_LRU) {
        const oldest = this.cache.keys().next().value
        /* v8 ignore next -- non-empty LRU cache always yields first key */
        if (oldest !== undefined) this.cache.delete(oldest)
      }
      const enriched: InlineDiffPayload = { ...payload, filePath: payload.filePath ?? payload.fileName ?? resolvedUri }
      this.cache.set(key, enriched)
      return enriched
    } catch (error) {
      return {
        ok: false,
        filePath: resolvedUri,
        error: error instanceof Error ? error.message : 'Failed to load diff',
      }
    }
  }

  private async toggleCard(info: DiffTargetInfo): Promise<void> {
    const nextSeq = (this.hostSeq.get(info.mountHost) ?? 0) + 1
    this.hostSeq.set(info.mountHost, nextSeq)
    const existing = this.activeCards.get(info.mountHost)
    if (existing) {
      existing.card.remove()
      this.activeCards.delete(info.mountHost)
      if (existing.filePath === info.filePath && existing.trigger === info.trigger) {
        return
      }
    }
    const payload = await this.fetchDiff(info)
    /* v8 ignore next -- disabled or superseded async click guard */
    if (!this.enabled || this.hostSeq.get(info.mountHost) !== nextSeq) return
    const card = this.renderCard(payload, info.mountHost)
    info.mountHost.insertAdjacentElement('afterend', card)
    this.activeCards.set(info.mountHost, { card, filePath: info.filePath, trigger: info.trigger })
  }

  private renderCard(payload: InlineDiffPayload, mountHost: HTMLElement): HTMLElement {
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

    const header = this.doc.createElement('div')
    header.className = 'ag-cs-inline-diff-header'

    const title = this.doc.createElement('span')
    title.className = 'ag-cs-inline-diff-path'
    title.textContent = payload.fileName ?? filePath
    header.appendChild(title)

    const stats = this.doc.createElement('span')
    stats.className = 'ag-cs-inline-diff-stats'
    const adds = payload.additions ?? 0
    const dels = payload.deletions ?? 0
    stats.textContent = `+${adds} -${dels}`
    header.appendChild(stats)

    const actions = this.doc.createElement('div')
    actions.className = 'ag-cs-inline-diff-actions'

    const sidebarBtn = this.doc.createElement('button')
    sidebarBtn.type = 'button'
    sidebarBtn.className = 'ag-cs-inline-diff-btn'
    sidebarBtn.textContent = translatePrism(this.localeCode, 'diffOpenSidebar')
    sidebarBtn.addEventListener('click', () =>{  this.openSidebar(filePath) })
    actions.appendChild(sidebarBtn)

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
    expandBtn.addEventListener('click', () => {
      const expanded = card.getAttribute('data-expanded') === 'true'
      card.setAttribute('data-expanded', expanded ? 'false' : 'true')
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
      card.remove()
      this.activeCards.delete(mountHost)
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
      notice.textContent = noticeText
      body.appendChild(notice)
    }

    const lines = payload.lines ?? []
    let currentLinesBox: HTMLDivElement | null = null

    const createHunkBox = (headerText: string): HTMLDivElement => {
      const hunkWrap = this.doc.createElement('div')
      hunkWrap.className = 'ag-cs-inline-diff-hunk'

      const hunkHeader = this.doc.createElement('button')
      hunkHeader.type = 'button'
      hunkHeader.className = 'ag-cs-inline-diff-hunk-header'
      hunkHeader.textContent = headerText

      const linesBox = this.doc.createElement('div')
      linesBox.className = 'ag-cs-inline-diff-lines'
      hunkHeader.addEventListener('click', () => {
        const folded = hunkWrap.getAttribute('data-folded') === 'true'
        hunkWrap.setAttribute('data-folded', folded ? 'false' : 'true')
        linesBox.hidden = !folded
      })
      hunkWrap.append(hunkHeader, linesBox)
      body.appendChild(hunkWrap)
      return linesBox
    }

    for (const line of lines) {
      if (line.kind === 'hunk') {
        currentLinesBox = createHunkBox(line.text)
        continue
      }
      if (currentLinesBox === null) {
        currentLinesBox = createHunkBox(filePath)
      }
      const row = this.doc.createElement('div')
      row.className = `ag-cs-inline-diff-line ag-cs-inline-diff-${line.kind}`

      const ln = this.doc.createElement('span')
      ln.className = 'ag-cs-inline-diff-ln'
      ln.textContent = line.ln
      row.appendChild(ln)

      const code = this.doc.createElement('span')
      code.className = 'ag-cs-inline-diff-code'
      code.textContent = `${line.sign}${line.text}`
      row.appendChild(code)

      currentLinesBox.appendChild(row)
    }

    card.appendChild(body)
    card.addEventListener('contextmenu', (ev) => {
      ev.preventDefault()
      ev.stopPropagation()
      this.openCardContextMenu(ev.clientX, ev.clientY, card, payload)
    })

    return card
  }

  private resolveStatusNotice(payload: InlineDiffPayload): string | null {
    if (payload.mode === 'binary') return translatePrism(this.localeCode, 'diffBinaryNotice')
    if (payload.truncated) return translatePrism(this.localeCode, 'diffLargeNotice')
    if (payload.mode === 'new-file') return translatePrism(this.localeCode, 'diffUntrackedNotice')
    if (payload.ok === false) {
      if (payload.reason === 'no-changes') return translatePrism(this.localeCode, 'diffEmptyNotice')
      return payload.error ?? 'Diff unavailable'
    }
    return null
  }

  private openCardContextMenu(
    x: number,
    y: number,
    card: HTMLElement,
    payload: InlineDiffPayload,
  ): void {
    this.closeContextMenu()
    const menu = this.doc.createElement('div')
    menu.className = 'ag-cs-diff-ctx-menu'
    menu.setAttribute('role', 'menu')

    /* v8 ignore next -- fetchDiff always populates filePath */
    const filePath = payload.filePath ?? ''
    const entries: Array<{ label: string; run: () => void }> = [
      {
        label: translatePrism(this.localeCode, 'diffCopyText'),
        run: () => {
          const text = (payload.lines ?? [])
            .map(l => `${l.sign}${l.text}`)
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
      {
        label: translatePrism(this.localeCode, 'diffOpenSidebar'),
        run: () =>{  this.openSidebar(filePath) },
      },
      {
        label: translatePrism(this.localeCode, 'diffExpandAll'),
        run: () => {
          card.querySelectorAll<HTMLElement>('.ag-cs-inline-diff-hunk').forEach((h) => {
            h.setAttribute('data-folded', 'false')
            const box = h.querySelector<HTMLElement>('.ag-cs-inline-diff-lines')
            /* v8 ignore next -- each hunk contains .ag-cs-inline-diff-lines */
            if (box) box.hidden = false
          })
        },
      },
      {
        label: translatePrism(this.localeCode, 'diffFoldAll'),
        run: () => {
          card.querySelectorAll<HTMLElement>('.ag-cs-inline-diff-hunk').forEach((h) => {
            h.setAttribute('data-folded', 'true')
            const box = h.querySelector<HTMLElement>('.ag-cs-inline-diff-lines')
            /* v8 ignore next -- each hunk contains .ag-cs-inline-diff-lines */
            if (box) box.hidden = true
          })
        },
      },
    ]

    for (const entry of entries) {
      const btn = this.doc.createElement('button')
      btn.type = 'button'
      btn.className = 'ag-cs-ctx-menu-item'
      btn.textContent = entry.label
      btn.addEventListener('click', (ev) => {
        ev.preventDefault()
        ev.stopPropagation()
        this.closeContextMenu()
        entry.run()
      })
      menu.appendChild(btn)
    }

    this.doc.body.appendChild(menu)
    menu.style.left = `${Math.max(8, Math.min(x, (this.win.innerWidth || 1024) - 210))}px`
    menu.style.top = `${Math.max(8, Math.min(y, (this.win.innerHeight || 768) - 190))}px`
    this.ctxMenuEl = menu
  }

  private openSidebar(filePath: string): void {
    if (this.onOpenInSidebar) {
      this.onOpenInSidebar(filePath)
      return
    }
    this.win.dispatchEvent(new CustomEvent('dsh:prism:omni-open', {
      detail: { target: filePath },
    }))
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
      this.ctxMenuEl.remove()
      this.ctxMenuEl = null
    }
  }
}
