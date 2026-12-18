/**
 * Feature #19 — Omni Bare-URL / Local-Path Detector & Context Menu Controller.
 * Zero DOM/observer footprint when disabled.
 * Uses CSS Custom Highlight API (`CSS.highlights`) + caretRangeFromPoint/caretPositionFromPoint
 * with `.ag-omni-autolink` fallback, and XMLSerializer for Mermaid diagrams.
 */

import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import type { PrismLinkTarget } from '../../shared/schema.ts'
import { createPrismDomObserver, type PrismDomSubscribe, type PrismDomSubscription } from './dom-observation.ts'
import { createOmniHighlightIndex, OMNI_EXCLUDED, OMNI_PROSE, omniTokens, type OmniHighlightIndex, type OmniToken } from './omni-highlight.ts'
import { isOmniRelativeFileHref, resolveOmniOpenTarget, splitOmniLineSuffix } from './omni-target.ts'
import { applyDraftToComposer, callPrismApi, isEditableTarget } from './prism-api.ts'

const CONTEXT_MENU_OPEN_EVENT = 'ag-prism:ctx-open'
const OTHER_PLUGIN_MENU_SELECTOR = '.ag-cs-ctx-menu, .ag-cs-diff-ctx-menu, .ag-omni-menu'

/** Convert local file:// URIs to paths before the host external-open RPC; remote hosts stay untouched. */
function toExternalLocalPath(target: string): string {
  if (!/^file:\/\//i.test(target)) return target
  try {
    const url = new URL(target)
    if (url.protocol !== 'file:' || url.hostname !== '') return target
    const decodedPath = decodeURIComponent(url.pathname)
    if (decodedPath === '' || decodedPath.includes('\0') || /[\x00-\x1f\x7f]/.test(decodedPath)) return target
    if (/^\/[A-Za-z]:[\\/]/.test(decodedPath)) {
      return decodedPath.slice(1).replaceAll('/', '\\')
    }
    return decodedPath
  } catch {
    return target
  }
}

const OMNI_REVEAL_LABELS: Readonly<Record<PrismLocaleCode, string>> = {
  'zh-CN': '在文件夹中显示',
  'zh-TW': '在資料夾中顯示',
  en: 'Reveal in Folder',
  ja: 'フォルダに表示',
  ko: '폴더에서 보기',
  es: 'Mostrar en carpeta',
  fr: 'Afficher dans le dossier',
  de: 'Im Ordner anzeigen',
  tr: 'Klasörde göster',
}

interface OmniElectronNative {
  revealInFilePicker?: (target: string) => Promise<void> | void
}

function encodeFileUriPath(target: string, windowsDrive = false): string {
  const segments = target.split('/')
  return segments
    .map((segment, index) => windowsDrive && index === 0 ? segment : encodeURIComponent(segment))
    .join('/')
}

/** Convert a local absolute path to the file URI expected by Harness/Electron native bridges. */
function toFileUri(target: string): string {
  if (/^file:\/\//i.test(target)) return target
  const normalized = target.replaceAll('\\', '/')
  if (/^[A-Za-z]:\//.test(normalized)) {
    return `file:///${encodeFileUriPath(normalized, true)}`
  }
  if (normalized.startsWith('/') && !normalized.startsWith('//')) {
    return `file://${encodeFileUriPath(normalized)}`
  }
  return target
}

/** Payload emitted when opening a target in the Omni side pane. */
export interface OmniOpenDetail {
  target: string
  workspaceRoot?: string | undefined
  kindOverride?: 'mermaid' | undefined
  inlineText?: string | undefined
  title?: string | undefined
  lineStart?: number | undefined
  lineEnd?: number | undefined
  column?: number | undefined
}

/** Configuration options for {@link OmniController}. */
export interface OmniControllerConfig {
  enabled: boolean
  linkTarget: PrismLinkTarget
  localeCode: PrismLocaleCode
  getWorkspaceRoot: () => string | undefined
  onOpenPane?: ((detail: OmniOpenDetail) => void) | undefined
  /** Native hosts route websites through their live browser preference, separate from file previews. */
  onOpenWeb?: ((url: string, destination?: 'builtin' | 'external') => void) | undefined
  /** Construction-only owner subscription; omission creates a standalone observation owner. */
  observeDom?: PrismDomSubscribe | undefined
  doc?: Document | undefined
  win?: Window | undefined
}

interface OmniHighlightHit {
  target: string
  node: Text
  rect: DOMRect | null
  hitEl: HTMLElement | null
}

interface OmniHoverCache {
  targetEl: Element
  node: Text
  value: string
  rect: DOMRect
  hitEl: HTMLElement
}

/** Controller scanning conversation prose for bare URLs/paths and Mermaid menus. */
export class OmniController {
  private enabled = false
  private linkTarget: PrismLinkTarget = 'builtin'
  private localeCode: PrismLocaleCode = 'en'
  private getWorkspaceRoot: () => string | undefined
  private onOpenPane?: ((detail: OmniOpenDetail) => void) | undefined
  private onOpenWeb?: OmniControllerConfig['onOpenWeb']
  private readonly doc: Document
  private readonly win: Window
  private attached = false
  private readonly observeDom: PrismDomSubscribe
  private observation: PrismDomSubscription | null = null
  private scanTimer: number | null = null
  private highlights: OmniHighlightIndex | undefined
  private wrappedSpans: HTMLElement[] = []
  private menuEl: HTMLDivElement | null = null
  private menuItems: HTMLButtonElement[] = []
  private menuIndex = -1
  private menuReturnFocus: HTMLElement | null = null
  private menuObserver: MutationObserver | null = null
  private hoverRaf: number | null = null
  private pendingPointerTarget: Element | null = null
  private pendingPointerX = 0
  private pendingPointerY = 0
  private lastPointerTarget: Element | null = null
  private lastPointerX = -9999
  private lastPointerY = -9999
  private lastHitCache: OmniHoverCache | null = null
  private hoverTargetEl: HTMLElement | null = null
  private hoverPreviousCursor = ''

  private readonly onClick = (ev: MouseEvent): void => {
    /* v8 ignore next -- listener bound only while enabled */
    if (!this.enabled) return
    if (ev.defaultPrevented || ev.button !== 0 || ev.shiftKey || ev.altKey) return
    const targetNode = this.eventElement(ev.target)
    if (!targetNode) return
    if (targetNode.closest('.ag-omni-menu, a[download]') || isEditableTarget(targetNode)) return

    const resolved = this.resolveTargetAtEvent(ev, targetNode, !this.hasTextSelection())
    if (!resolved) return

    if (this.onOpenWeb && this.isWebsite(resolved)) {
      // Modified anchors retain the host/browser's normal new-tab and download gestures.
      if ((ev.ctrlKey || ev.metaKey) && targetNode.closest('a[href]')) return
      ev.preventDefault()
      ev.stopPropagation()
      this.onOpenWeb(this.resolveActivationTarget(resolved), ev.ctrlKey || ev.metaKey ? 'external' : undefined)
      return
    }

    ev.preventDefault()
    ev.stopPropagation()

    const invert = ev.ctrlKey || ev.metaKey
    const effectiveMode: PrismLinkTarget = invert
      ? (this.linkTarget === 'builtin' ? 'external' : 'builtin')
      : this.linkTarget

    if (effectiveMode === 'external') {
      void this.openExternal(resolved)
    } else {
      this.openBuiltin(resolved)
    }
  }

  private readonly onContextMenu = (ev: MouseEvent): void => {
    /* v8 ignore next -- listener bound only while enabled */
    if (!this.enabled || ev.shiftKey) return
    if (ev.defaultPrevented) {
      this.closeMenu()
      return
    }
    const targetNode = this.eventElement(ev.target)
    if (!targetNode) return
    if (isEditableTarget(targetNode)) return
    if (targetNode.closest('.ag-omni-menu')) {
      this.closeMenu()
      return
    }

    // Harness/native browser owns the context menu on regular HTTP(S) anchors.
    // Prism-rendered thought overlays remain Omni targets.
    const nativeAnchor = targetNode.closest<HTMLAnchorElement>('a[href]')
    if (nativeAnchor && !nativeAnchor.closest('.ag-prism-thought-overlay')) {
      const href = (nativeAnchor.getAttribute('href') ?? '').trim()
      if (/^https?:\/\//i.test(href)) {
        this.closeMenu()
        return
      }
    }

    const mermaidSvg = targetNode.closest<SVGElement>('.mermaid svg, [data-mermaid] svg, svg[data-mermaid]')
    if (mermaidSvg) {
      ev.preventDefault()
      ev.stopPropagation()
      this.openMermaidMenu(ev.clientX, ev.clientY, mermaidSvg)
      return
    }

    const resolved = this.resolveTargetAtEvent(ev, targetNode)
    if (!resolved) return

    ev.preventDefault()
    ev.stopPropagation()
    this.openTargetMenu(ev.clientX, ev.clientY, resolved)
  }

  private readonly onOtherCtxOpen = (ev: Event): void => {
    const source = (ev as CustomEvent<{ source?: unknown } | null>).detail?.source
    if (source !== 'omni') this.closeMenu()
  }

  private readonly onDismissPointer = (ev: Event): void => {
    if (!this.menuEl) return
    const t = ev.target
    if (t instanceof Node && this.menuEl.contains(t)) return
    this.closeMenu()
  }

  private readonly onDismissViewport = (ev: Event): void => {
    if (this.menuEl) {
      if (ev.type === 'scroll' && ev.target instanceof Node && this.menuEl.contains(ev.target)) return
      this.closeMenu()
    }
    this.cancelHoverTracking()
  }

  private readonly onPointerMove = (ev: MouseEvent): void => {
    if (!this.enabled || !this.highlights) {
      this.cancelHoverTracking()
      return
    }
    const target = ev.target
    if (!(target instanceof Element) || !target.isConnected
      || !target.closest(OMNI_PROSE) || target.closest(OMNI_EXCLUDED)) {
      this.cancelHoverTracking()
      return
    }
    if (target === this.lastPointerTarget
      && Math.abs(ev.clientX - this.lastPointerX) < 3
      && Math.abs(ev.clientY - this.lastPointerY) < 3) return

    this.pendingPointerTarget = target
    this.pendingPointerX = ev.clientX
    this.pendingPointerY = ev.clientY
    if (typeof this.win.requestAnimationFrame === 'function') {
      if (this.hoverRaf === null) {
        this.hoverRaf = this.win.requestAnimationFrame(() => {
          this.flushPointerMove()
        })
      }
      return
    }
    this.flushPointerMove()
  }

  private readonly onKeyDown = (ev: KeyboardEvent): void => {
    const menu = this.menuEl
    if (menu) {
      if (ev.defaultPrevented || ev.isComposing || ev.keyCode === 229) return
      const target = ev.target
      if (target instanceof Node && !menu.contains(target)
        && target !== this.doc && target !== this.doc.body && target !== this.doc.documentElement) return
      if (ev.key === 'Escape') {
        ev.preventDefault()
        ev.stopPropagation()
        this.closeMenu(true)
        return
      }
      if (ev.key === 'Tab') {
        if (!ev.ctrlKey && !ev.altKey && !ev.metaKey) this.closeMenu(true)
        return
      }
      if (ev.ctrlKey || ev.altKey || ev.metaKey || ev.shiftKey) return
      if (ev.key === 'ArrowDown') {
        ev.preventDefault()
        ev.stopPropagation()
        this.highlightMenuIndex(this.menuIndex + 1)
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault()
        ev.stopPropagation()
        this.highlightMenuIndex(this.menuIndex - 1)
      } else if (ev.key === 'Home') {
        ev.preventDefault()
        ev.stopPropagation()
        this.highlightMenuIndex(0)
      } else if (ev.key === 'End') {
        ev.preventDefault()
        ev.stopPropagation()
        this.highlightMenuIndex(this.menuItems.length - 1)
      } else if (ev.key === 'Enter' || ev.key === ' ') {
        const eventItem = target instanceof HTMLButtonElement ? target : null
        const focused = eventItem
          ? this.menuItems.indexOf(eventItem)
          : this.menuItems.indexOf(this.doc.activeElement as HTMLButtonElement)
        const index = focused >= 0 ? focused : this.menuIndex
        if (index >= 0) {
          ev.preventDefault()
          ev.stopPropagation()
          this.menuItems[index]?.click()
        }
      }
      return
    }
    if (ev.defaultPrevented || ev.isComposing || ev.keyCode === 229
      || ev.ctrlKey || ev.altKey || ev.metaKey || ev.shiftKey) return
    if (ev.key === 'Enter' && ev.target instanceof HTMLElement && ev.target.matches('.ag-omni-autolink')) {
      ev.preventDefault()
      ev.target.click()
    }
  }

  constructor(config: OmniControllerConfig) {
    this.doc = config.doc ?? document
    this.win = config.win ?? window
    this.observeDom = config.observeDom ?? createPrismDomObserver(this.doc).subscribe
    this.getWorkspaceRoot = config.getWorkspaceRoot
    this.onOpenPane = config.onOpenPane
    this.onOpenWeb = config.onOpenWeb
    this.configure(config)
  }

  /**
   * Apply configuration updates and manage controller lifecycle.
   * @param config - Partial configuration update.
   */
  configure(config: Partial<OmniControllerConfig>): void {
    if (config.linkTarget) this.linkTarget = config.linkTarget
    if (config.localeCode) this.localeCode = config.localeCode
    if (config.getWorkspaceRoot) this.getWorkspaceRoot = config.getWorkspaceRoot
    if (config.onOpenPane) this.onOpenPane = config.onOpenPane
    if ('onOpenWeb' in config) this.onOpenWeb = config.onOpenWeb
    if (typeof config.enabled === 'boolean') {
      this.enabled = config.enabled
      if (this.enabled) {
        this.attach()
      } else {
        this.destroy()
      }
    }
  }

  /** Attach DOM observers and pointer/keyboard listeners, then run initial scan. */
  attach(): void {
    if (!this.enabled || this.attached) return
    this.doc.addEventListener('click', this.onClick, true)
    this.doc.addEventListener('contextmenu', this.onContextMenu, true)
    this.doc.addEventListener('pointerdown', this.onDismissPointer, true)
    this.doc.addEventListener('keydown', this.onKeyDown, true)
    this.doc.addEventListener('mousemove', this.onPointerMove, { passive: true })
    this.doc.addEventListener('visibilitychange', this.onDismissViewport)
    this.win.addEventListener('scroll', this.onDismissViewport, true)
    this.win.addEventListener('resize', this.onDismissViewport)
    this.win.addEventListener('blur', this.onDismissViewport)
    this.win.addEventListener(CONTEXT_MENU_OPEN_EVENT, this.onOtherCtxOpen)

    this.highlights = createOmniHighlightIndex(this.doc, this.win)
    this.observation = this.observeDom([{
      target: this.doc.body,
      options: {
        childList: true,
        subtree: true,
        characterData: true,
        ...(this.highlights ? { attributeFilter: ['contenteditable'] } : {}),
      },
    }], (records) => {
      if (this.highlights) this.highlights.onMutations(records)
      else this.scheduleScan()
      this.cancelHoverTracking()
    })
    this.attached = true
    this.scanDocument()
  }

  /** Disconnect observers, clear highlights/spans, and detach all listeners. */
  destroy(): void {
    this.enabled = false
    this.cancelHoverTracking()
    this.closeMenu()
    if (this.scanTimer !== null) {
      this.win.clearTimeout(this.scanTimer)
      this.scanTimer = null
    }
    this.observation?.unsubscribe()
    this.observation = null
    this.highlights?.destroy()
    this.highlights = undefined
    this.clearFallbacks()
    if (!this.attached) return
    this.doc.removeEventListener('click', this.onClick, true)
    this.doc.removeEventListener('contextmenu', this.onContextMenu, true)
    this.doc.removeEventListener('pointerdown', this.onDismissPointer, true)
    this.doc.removeEventListener('keydown', this.onKeyDown, true)
    this.doc.removeEventListener('mousemove', this.onPointerMove)
    this.doc.removeEventListener('visibilitychange', this.onDismissViewport)
    this.win.removeEventListener('scroll', this.onDismissViewport, true)
    this.win.removeEventListener('resize', this.onDismissViewport)
    this.win.removeEventListener('blur', this.onDismissViewport)
    this.win.removeEventListener(CONTEXT_MENU_OPEN_EVENT, this.onOtherCtxOpen)
    this.attached = false
  }

  /** Scan prose regions for bare URLs and local paths to highlight or linkify. */
  scanDocument(): void {
    if (!this.enabled) return
    if (this.highlights) {
      this.highlights.scanDocument()
      return
    }
    const retained: HTMLElement[] = []
    for (const span of this.wrappedSpans) {
      const parent = span.parentElement
      if (span.isConnected && parent?.closest(OMNI_PROSE)
        && !parent.closest(OMNI_EXCLUDED) && span.textContent === span.getAttribute('data-omni-target')) {
        retained.push(span)
      } else if (span.parentNode) {
        span.parentNode.replaceChild(this.doc.createTextNode(span.textContent), span)
      }
    }
    this.wrappedSpans = retained
    for (const scope of this.doc.querySelectorAll(OMNI_PROSE)) {
      if (scope.parentElement?.closest(OMNI_PROSE) || scope.closest(OMNI_EXCLUDED)) continue
      const walker = this.doc.createTreeWalker(scope, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
        acceptNode: node => node instanceof Element && node.matches(OMNI_EXCLUDED)
          ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
      })
      const textNodes: Text[] = []
      let current = walker.nextNode()
      while (current) {
        if (current instanceof Text) textNodes.push(current)
        current = walker.nextNode()
      }
      for (const node of textNodes) {
        const matches = omniTokens(node.data)
        if (matches.length > 0) this.wrapFallbackAutolinks(node, matches)
      }
    }
  }

  private scheduleScan(): void {
    if (!this.enabled || this.scanTimer !== null) return
    this.scanTimer = this.win.setTimeout(() => {
      this.scanTimer = null
      this.scanDocument()
    }, 60)
  }

  private wrapFallbackAutolinks(node: Text, matches: OmniToken[]): void {
    const parent = node.parentNode
    /* v8 ignore next -- textNode scanned from DOM always has parentNode */
    if (!parent) return
    const text = node.data
    const frag = this.doc.createDocumentFragment()
    let cursor = 0
    for (const hit of matches) {
      if (hit.start > cursor) {
        frag.appendChild(this.doc.createTextNode(text.slice(cursor, hit.start)))
      }
      const span = this.doc.createElement('span')
      span.className = 'ag-omni-autolink'
      span.setAttribute('data-omni-target', hit.value)
      span.setAttribute('role', 'link')
      span.tabIndex = 0
      span.textContent = hit.value
      const position = splitOmniLineSuffix(hit.value)
      if (position.lineStart !== null) span.setAttribute('data-omni-line-start', String(position.lineStart))
      if (position.lineEnd !== null) span.setAttribute('data-omni-line-end', String(position.lineEnd))
      if (position.column !== null) span.setAttribute('data-omni-line-column', String(position.column))
      this.wrappedSpans.push(span)
      frag.appendChild(span)
      cursor = hit.end
    }
    if (cursor < text.length) {
      frag.appendChild(this.doc.createTextNode(text.slice(cursor)))
    }
    parent.replaceChild(frag, node)
  }

  private clearFallbacks(): void {
    for (const span of this.wrappedSpans) {
      if (span.parentNode) {
        span.parentNode.replaceChild(this.doc.createTextNode(span.textContent), span)
      }
    }
    this.wrappedSpans = []
  }

  private eventElement(target: EventTarget | null): Element | null {
    if (target instanceof Element) return target
    return target instanceof Node ? target.parentElement : null
  }

  private hasTextSelection(): boolean {
    try {
      return Boolean(this.win.getSelection()?.toString().trim())
    } catch {
      return false
    }
  }

  private resolveTargetAtEvent(ev: MouseEvent, targetEl: Element, allowHighlight = true): string | null {
    const autolink = targetEl.closest<HTMLElement>('.ag-omni-autolink, [data-omni-target]')
    if (autolink) {
      return autolink.getAttribute('data-omni-target') ?? (autolink.textContent.trim() || null)
    }
    const anchor = targetEl.closest<HTMLAnchorElement>('a[href]')
    if (anchor) {
      const href = anchor.getAttribute('href')
      if (href && /^(https?:|file:|[a-z]:[\\/])/i.test(href)) {
        return href
      }
      if (href && anchor.closest(OMNI_PROSE)
        && (href.startsWith('/') && !href.startsWith('//') || isOmniRelativeFileHref(href))) {
        return href
      }
    }

    if (!allowHighlight) return null
    return this.hitTestHighlightedToken(ev.clientX, ev.clientY, targetEl)?.target ?? null
  }

  private hitTestHighlightedToken(clientX: number, clientY: number, scopeEl?: Element): OmniHighlightHit | null {
    if (!this.highlights || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return null
    const caret = this.caretOffsetAtPoint(clientX, clientY)
    if (!caret || caret.node.nodeType !== 3) return null
    const node = caret.node as Text
    if (scopeEl && !scopeEl.contains(node)) return null
    const target = this.highlights.targetAt(node, caret.offset)
    if (!target) return null
    const token = omniTokens(node.data).find(candidate => (
      candidate.value === target && caret.offset >= candidate.start && caret.offset <= candidate.end
    ))
    if (!token) return null

    let range: Range
    try {
      range = this.doc.createRange()
      range.setStart(node, token.start)
      range.setEnd(node, token.end)
    } catch {
      return null
    }
    const geometry = this.findHitRangeRect(range, clientX, clientY)
    if (!geometry.hit) return null
    const parent = node.parentElement
    const hitEl = parent && parent !== this.doc.documentElement
      ? parent
      : scopeEl instanceof HTMLElement
        ? scopeEl
        : null
    return { target, node, rect: geometry.rect, hitEl }
  }

  private findHitRangeRect(
    range: Range,
    clientX: number,
    clientY: number,
  ): { hit: boolean; rect: DOMRect | null } {
    if (typeof range.getClientRects !== 'function') return { hit: true, rect: null }
    let rects: DOMRectList | null | undefined
    try {
      rects = range.getClientRects()
    } catch {
      return { hit: true, rect: null }
    }
    if (!rects || rects.length === 0) return { hit: true, rect: null }
    for (let index = 0; index < rects.length; index++) {
      const rect = rects[index]
      if (rect && this.rectContains(rect, clientX, clientY)) return { hit: true, rect }
    }
    return { hit: false, rect: null }
  }

  private rectContains(rect: DOMRect, clientX: number, clientY: number): boolean {
    return clientX >= rect.left - 2
      && clientX <= rect.right + 2
      && clientY >= rect.top - 2
      && clientY <= rect.bottom + 2
  }

  private flushPointerMove(): void {
    this.hoverRaf = null
    const target = this.pendingPointerTarget
    const clientX = this.pendingPointerX
    const clientY = this.pendingPointerY
    this.pendingPointerTarget = null
    if (!target || !target.isConnected) {
      this.lastHitCache = null
      this.setHoverTarget(null)
      return
    }
    this.evaluatePointerHover(target, clientX, clientY)
  }

  private evaluatePointerHover(targetEl: Element, clientX: number, clientY: number): void {
    if (!this.enabled || !this.highlights || !targetEl.closest(OMNI_PROSE) || targetEl.closest(OMNI_EXCLUDED)) {
      this.lastHitCache = null
      this.setHoverTarget(null)
      return
    }
    this.lastPointerTarget = targetEl
    this.lastPointerX = clientX
    this.lastPointerY = clientY
    const cached = this.lastHitCache
    if (cached && cached.targetEl === targetEl
      && cached.node.isConnected && cached.node.data === cached.value
      && this.rectContains(cached.rect, clientX, clientY)) {
      this.setHoverTarget(cached.hitEl)
      return
    }
    const hit = this.hitTestHighlightedToken(clientX, clientY, targetEl)
    if (!hit) {
      this.lastHitCache = null
      this.setHoverTarget(null)
      return
    }
    const hitEl = hit.hitEl ?? (targetEl instanceof HTMLElement ? targetEl : null)
    this.lastHitCache = hit.rect && hitEl ? {
      targetEl,
      node: hit.node,
      value: hit.node.data,
      rect: hit.rect,
      hitEl,
    } : null
    this.setHoverTarget(hitEl)
  }

  private setHoverTarget(next: HTMLElement | null): void {
    if (next === this.hoverTargetEl) return
    if (this.hoverTargetEl) {
      this.hoverTargetEl.removeAttribute('data-ag-omni-hover-token')
      this.hoverTargetEl.style.cursor = this.hoverPreviousCursor
    }
    this.hoverTargetEl = next
    this.hoverPreviousCursor = ''
    if (next) {
      this.hoverPreviousCursor = next.style.cursor
      next.setAttribute('data-ag-omni-hover-token', '1')
      next.style.cursor = 'pointer'
    }
  }

  private cancelHoverTracking(): void {
    if (this.hoverRaf !== null) {
      if (typeof this.win.cancelAnimationFrame === 'function') {
        this.win.cancelAnimationFrame(this.hoverRaf)
      }
      this.hoverRaf = null
    }
    this.pendingPointerTarget = null
    this.lastPointerTarget = null
    this.lastPointerX = -9999
    this.lastPointerY = -9999
    this.lastHitCache = null
    this.setHoverTarget(null)
  }

  private caretOffsetAtPoint(x: number, y: number): { node: Node; offset: number } | null {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null
    const docCompat = this.doc as unknown as {
      caretPositionFromPoint?: (px: number, py: number) => { offsetNode: Node; offset: number } | null
      caretRangeFromPoint?: (px: number, py: number) => Range | null
    }
    try {
      if (typeof docCompat.caretPositionFromPoint === 'function') {
        const pos = docCompat.caretPositionFromPoint(x, y)
        if (pos) return { node: pos.offsetNode, offset: pos.offset }
      }
      if (typeof docCompat.caretRangeFromPoint === 'function') {
        const r = docCompat.caretRangeFromPoint(x, y)
        if (r) return { node: r.startContainer, offset: r.startOffset }
      }
    } catch {
      return null
    }
    return null
  }

  private resolveActivationTarget(rawTarget: string): string {
    const trimmed = rawTarget.trim()
    if (/^localhost:\d{1,5}(?:\/|$)/i.test(trimmed)) {
      return `http://${trimmed}`
    }
    return resolveOmniOpenTarget(trimmed, this.getWorkspaceRoot()).target
  }

  private isWebsite(target: string): boolean {
    return /^(https?:\/\/|localhost:\d{1,5}(?:\/|$))/i.test(target.trim())
  }

  private openBuiltin(target: string): void {
    const activatedTarget = this.resolveActivationTarget(target)
    const website = this.isWebsite(activatedTarget)
    if (this.onOpenWeb && website) {
      this.onOpenWeb(activatedTarget, 'builtin')
      return
    }
    const resolved = website
      ? { target: activatedTarget, lineStart: null, lineEnd: null, column: null }
      : resolveOmniOpenTarget(target, this.getWorkspaceRoot())
    const detail: OmniOpenDetail = {
      target: resolved.target,
      workspaceRoot: this.getWorkspaceRoot(),
      ...(resolved.lineStart !== null ? { lineStart: resolved.lineStart } : {}),
      ...(resolved.lineEnd !== null ? { lineEnd: resolved.lineEnd } : {}),
      ...(resolved.column !== null ? { column: resolved.column } : {}),
    }
    if (this.onOpenPane) {
      this.onOpenPane(detail)
      return
    }
    this.win.dispatchEvent(new CustomEvent('dsh:prism:omni-open', { detail }))
  }

  private async openExternal(target: string): Promise<void> {
    const activatedTarget = this.resolveActivationTarget(target)
    if (this.onOpenWeb && this.isWebsite(activatedTarget)) {
      this.onOpenWeb(activatedTarget, 'external')
      return
    }
    const externalTarget = toExternalLocalPath(resolveOmniOpenTarget(activatedTarget).target)
    try {
      await callPrismApi('/prism-api/omni/rpc', {
        method: 'POST',
        body: { action: 'openExternal', target: externalTarget },
        doc: this.doc,
      })
    } catch {
      /* blocked schemes/executables fail closed on host */
    }
  }

  private async revealInFolder(target: string): Promise<void> {
    const resolvedTarget = resolveOmniOpenTarget(target, this.getWorkspaceRoot()).target
    const localPath = toExternalLocalPath(resolvedTarget)
    if (!/^[A-Za-z]:[\\/]/.test(localPath) && !(localPath.startsWith('/') && !localPath.startsWith('//'))) {
      return
    }
    const native = (this.win as Window & { electronNative?: OmniElectronNative }).electronNative
    if (typeof native?.revealInFilePicker === 'function') {
      try {
        await native.revealInFilePicker(toFileUri(localPath))
        return
      } catch {
        /* Fall through to the scoped host bridge. */
      }
    }
    try {
      await callPrismApi('/prism-api/omni/rpc', {
        method: 'POST',
        body: { action: 'revealInFolder', path: localPath },
        doc: this.doc,
      })
    } catch {
      /* Reveal failures stay closed; never substitute the default open action. */
    }
  }

  private openTargetMenu(x: number, y: number, target: string): void {
    const website = this.isWebsite(this.resolveActivationTarget(target))
    const items: Array<{ label: string; run: () => void }> = [
      {
        label: translatePrism(this.localeCode, 'omniMention'),
        run: () => {
          applyDraftToComposer(`@${target} `, this.doc, true)
        },
      },
      {
        label: website
          ? translatePrism(this.localeCode, 'omniOpenBuiltin')
          : OMNI_REVEAL_LABELS[this.localeCode],
        run: website
          ? () => { this.openBuiltin(target) }
          : () => { void this.revealInFolder(target) },
      },
      {
        label: translatePrism(this.localeCode, 'omniOpenExternal'),
        run: () => {
          void this.openExternal(target)
        },
      },
      {
        label: translatePrism(this.localeCode, 'omniCopyPath'),
        run: () => {
          void this.win.navigator.clipboard.writeText(target).catch(() => undefined)
        },
      },
    ]
    this.openMenu(x, y, items, 170)
  }

  private openMermaidMenu(x: number, y: number, svgEl: SVGElement): void {
    this.openMenu(x, y, [{
      label: translatePrism(this.localeCode, 'omniZoomDiagram'),
      run: () => {
        const serialized = new XMLSerializer().serializeToString(svgEl)
        const detail: OmniOpenDetail = {
          target: 'mermaid://diagram',
          kindOverride: 'mermaid',
          inlineText: serialized,
          title: 'Mermaid Diagram',
        }
        if (this.onOpenPane) {
          this.onOpenPane(detail)
        } else {
          this.win.dispatchEvent(new CustomEvent('dsh:prism:omni-open', { detail }))
        }
      },
    }], 90)
  }

  private openMenu(
    x: number,
    y: number,
    items: Array<{ label: string; run: () => void }>,
    fallbackHeight: number,
  ): void {
    const active = this.doc.activeElement
    const activeInForeignMenu = active instanceof Element
      && active.closest(OTHER_PLUGIN_MENU_SELECTOR) !== null
      && !(this.menuEl && this.menuEl.contains(active))
    const returnFocus = active instanceof HTMLElement
      && active !== this.doc.body
      && active !== this.doc.documentElement
      && !activeInForeignMenu
      && !(this.menuEl && this.menuEl.contains(active))
      ? active
      : this.menuReturnFocus
    this.closeMenu()

    const menu = this.doc.createElement('div')
    menu.className = 'ag-omni-menu'
    menu.setAttribute('role', 'menu')
    menu.setAttribute('aria-orientation', 'vertical')
    menu.setAttribute('data-testid', 'prism-omni-menu')
    menu.tabIndex = -1

    const buttons: HTMLButtonElement[] = []
    items.forEach((item, index) => {
      const btn = this.doc.createElement('button')
      btn.type = 'button'
      btn.className = 'ag-cs-ctx-menu-item'
      btn.setAttribute('role', 'menuitem')
      btn.tabIndex = -1
      btn.textContent = item.label
      btn.addEventListener('mouseenter', () => {
        if (this.menuEl !== menu) return
        this.highlightMenuIndex(index)
      })
      btn.addEventListener('click', (ev) => {
        ev.preventDefault()
        ev.stopPropagation()
        if (!this.enabled || this.menuEl !== menu || !menu.isConnected) return
        this.closeMenu(true)
        item.run()
      })
      buttons.push(btn)
      menu.appendChild(btn)
    })

    this.doc.body.appendChild(menu)
    this.menuEl = menu
    this.menuItems = buttons
    this.menuReturnFocus = returnFocus

    const rect = menu.getBoundingClientRect()
    const width = rect.width || 210
    const height = rect.height || fallbackHeight
    const viewportWidth = this.win.innerWidth || 1024
    const viewportHeight = this.win.innerHeight || 768
    menu.style.left = `${Math.max(8, Math.min(x, viewportWidth - width - 8))}px`
    menu.style.top = `${Math.max(8, Math.min(y, viewportHeight - height - 8))}px`
    this.observeForeignMenus()
    this.emitContextMenuOpen()
    if (this.menuEl !== menu || !menu.isConnected) return
    this.highlightMenuIndex(0)
  }

  private emitContextMenuOpen(): void {
    const inlineDiff = (this.win as unknown as {
      __agPrismInlineDiff?: { closeMenuIfOpen?: () => void }
    }).__agPrismInlineDiff
    try { inlineDiff?.closeMenuIfOpen?.() } catch { /* optional foreign plugin hook */ }
    const EventCtor = (this.win as unknown as { CustomEvent?: typeof CustomEvent }).CustomEvent
      ?? (typeof CustomEvent === 'function' ? CustomEvent : undefined)
    if (EventCtor === undefined) return
    try {
      this.win.dispatchEvent(new EventCtor(CONTEXT_MENU_OPEN_EVENT, { detail: { source: 'omni' } }))
    } catch { /* optional cross-menu notification */ }
  }

  private observeForeignMenus(): void {
    this.disconnectMenuObserver()
    if (typeof MutationObserver !== 'function' || this.doc.body === null) return
    const observer = new MutationObserver((records) => {
      if (this.menuEl === null) return
      for (const record of records) {
        if (record.type !== 'childList') continue
        for (const node of record.addedNodes) {
          if (!(node instanceof Element) || node === this.menuEl) continue
          if (node.matches(OTHER_PLUGIN_MENU_SELECTOR)
            || node.querySelector(OTHER_PLUGIN_MENU_SELECTOR) !== null) {
            this.closeMenu()
            return
          }
        }
      }
    })
    observer.observe(this.doc.body, { childList: true, subtree: true })
    this.menuObserver = observer
  }

  private disconnectMenuObserver(): void {
    this.menuObserver?.disconnect()
    this.menuObserver = null
  }

  private highlightMenuIndex(index: number): void {
    if (!this.menuItems.length) return
    const next = ((index % this.menuItems.length) + this.menuItems.length) % this.menuItems.length
    this.menuIndex = next
    this.menuItems.forEach((btn, itemIndex) => {
      if (itemIndex === next) {
        btn.setAttribute('data-active', '1')
        btn.tabIndex = 0
        btn.focus({ preventScroll: true })
      } else {
        btn.removeAttribute('data-active')
        btn.tabIndex = -1
      }
    })
  }

  private closeMenu(restoreFocus = false): void {
    this.disconnectMenuObserver()
    const menu = this.menuEl
    const returnFocus = this.menuReturnFocus
    this.menuEl = null
    this.menuItems = []
    this.menuIndex = -1
    this.menuReturnFocus = null
    menu?.remove()
    if (restoreFocus && returnFocus?.isConnected) {
      returnFocus.focus({ preventScroll: true })
    }
  }
}
