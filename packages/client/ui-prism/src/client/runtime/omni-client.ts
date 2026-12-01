/**
 * Feature #19 — Omni Bare-URL / Local-Path Detector & Context Menu Controller.
 * Zero DOM/observer footprint when disabled.
 * Uses CSS Custom Highlight API (`CSS.highlights`) + caretRangeFromPoint/caretPositionFromPoint
 * with `.ag-omni-autolink` fallback, and XMLSerializer for Mermaid diagrams.
 */

import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import type { PrismLinkTarget } from '../../shared/schema.ts'
import { createPrismDomObserver, type PrismDomSubscribe, type PrismDomSubscription } from './dom-observation.ts'
import { applyDraftToComposer, callPrismApi, isEditableTarget } from './prism-api.ts'

/** Payload emitted when opening a target in the Omni side pane. */
export interface OmniOpenDetail {
  target: string
  workspaceRoot?: string | undefined
  kindOverride?: 'mermaid' | undefined
  inlineText?: string | undefined
  title?: string | undefined
}

/** Configuration options for {@link OmniController}. */
export interface OmniControllerConfig {
  enabled: boolean
  linkTarget: PrismLinkTarget
  localeCode: PrismLocaleCode
  getWorkspaceRoot: () => string | undefined
  onOpenPane?: ((detail: OmniOpenDetail) => void) | undefined
  /** Construction-only owner subscription; omission creates a standalone observation owner. */
  observeDom?: PrismDomSubscribe | undefined
  doc?: Document | undefined
  win?: Window | undefined
}

interface DetectedOmniRange {
  range: Range
  target: string
}

const PROSE_SCOPE_SELECTOR = [
  '[data-assistant-markdown]',
  '[data-user-bubble]',
  '[data-chat-flow]',
  '[data-message-id]',
  '[data-testid="conversation-view"]',
  '[data-testid="message-list"]',
  '.prose',
].join(',')

const SKIP_SCAN_SELECTOR = [
  'a',
  'button',
  'input',
  'textarea',
  'select',
  '[contenteditable="true"]',
  '.ag-cs-inline-diff-card',
  '.ag-omni-autolink',
  '.ag-omni-menu',
  '.ag-cs-ctx-menu',
].join(',')

const OMNI_TOKEN_RE = new RegExp(
  '(?:https?:\\/\\/[^\\s<>"\'`)\\]]+|file:\\/\\/\\/[^\\s<>"\'`)\\]]+|(?<![A-Za-z0-9_/.:-])localhost:\\d{1,5}(?:\\/[^\\s<>"\'`)\\]]*)?'
  + '|(?:[A-Za-z]:[\\\\/]|\\/(?:Users|home|var|opt|etc|Volumes|mnt|workspace|packages|src|apps)\\/)[^\\s<>"\'`)\\]:,;]+(?::\\d+(?::\\d+)?)?'
  + '|(?<![A-Za-z0-9_/.:\\\\-])(?:[A-Za-z0-9_.-]+[\\\\/])+[A-Za-z0-9_.-]+\\.[A-Za-z][A-Za-z0-9]{0,9}(?::\\d+(?::\\d+)?)?)',
  'g',
)

const HIGHLIGHT_KEY = 'ag-omni-link'

/** Controller scanning conversation prose for bare URLs/paths and Mermaid menus. */
export class OmniController {
  private enabled = false
  private linkTarget: PrismLinkTarget = 'builtin'
  private localeCode: PrismLocaleCode = 'en'
  private getWorkspaceRoot: () => string | undefined
  private onOpenPane?: ((detail: OmniOpenDetail) => void) | undefined
  private readonly doc: Document
  private readonly win: Window
  private attached = false
  private readonly observeDom: PrismDomSubscribe
  private observation: PrismDomSubscription | null = null
  private scanTimer: number | null = null
  private detectedRanges: DetectedOmniRange[] = []
  private wrappedSpans: HTMLElement[] = []
  private menuEl: HTMLDivElement | null = null

  private readonly onClick = (ev: MouseEvent): void => {
    /* v8 ignore next -- listener bound only while enabled */
    if (!this.enabled) return
    const targetNode = ev.target
    if (!(targetNode instanceof Element)) return
    if (targetNode.closest('.ag-omni-menu')) return

    const resolved = this.resolveTargetAtEvent(ev, targetNode)
    if (!resolved) return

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
    const targetNode = ev.target
    if (!(targetNode instanceof Element)) return
    if (isEditableTarget(targetNode)) return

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

  private readonly onDismissPointer = (ev: Event): void => {
    if (!this.menuEl) return
    const t = ev.target
    if (t instanceof Node && this.menuEl.contains(t)) return
    this.closeMenu()
  }

  private readonly onKeyDown = (ev: KeyboardEvent): void => {
    if (ev.key === 'Escape') {
      this.closeMenu()
    }
  }

  constructor(config: OmniControllerConfig) {
    this.doc = config.doc ?? document
    this.win = config.win ?? window
    this.observeDom = config.observeDom ?? createPrismDomObserver(this.doc).subscribe
    this.getWorkspaceRoot = config.getWorkspaceRoot
    this.onOpenPane = config.onOpenPane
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
    if (typeof config.enabled === 'boolean') {
      this.enabled = config.enabled
      if (this.enabled) {
        this.attach()
        this.scheduleScan()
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

    this.observation = this.observeDom([
      { target: this.doc.body, options: { childList: true, subtree: true, characterData: true } },
    ], () => { this.scheduleScan() })
    this.attached = true
    this.scanDocument()
  }

  /** Disconnect observers, clear highlights/spans, and detach all listeners. */
  destroy(): void {
    this.enabled = false
    this.closeMenu()
    if (this.scanTimer !== null) {
      this.win.clearTimeout(this.scanTimer)
      this.scanTimer = null
    }
    this.observation?.unsubscribe()
    this.observation = null
    this.clearHighlightsAndFallbacks()
    if (!this.attached) return
    this.doc.removeEventListener('click', this.onClick, true)
    this.doc.removeEventListener('contextmenu', this.onContextMenu, true)
    this.doc.removeEventListener('pointerdown', this.onDismissPointer, true)
    this.doc.removeEventListener('keydown', this.onKeyDown, true)
    this.attached = false
  }

  /** Scan prose regions for bare URLs and local paths to highlight or linkify. */
  scanDocument(): void {
    if (!this.enabled) return
    const supportsCssHighlights = this.supportsCssHighlights()
    const retained: HTMLElement[] = []
    for (const span of this.wrappedSpans) {
      const parent = span.parentElement
      if (!supportsCssHighlights && span.isConnected && parent?.closest(PROSE_SCOPE_SELECTOR)
        && !parent.closest(SKIP_SCAN_SELECTOR) && span.textContent === span.getAttribute('data-omni-target')) {
        retained.push(span)
      } else if (span.parentNode) {
        span.parentNode.replaceChild(this.doc.createTextNode(span.textContent), span)
      }
    }
    this.wrappedSpans = retained
    const scopes = Array.from(this.doc.querySelectorAll<HTMLElement>(PROSE_SCOPE_SELECTOR))

    const seenTextNodes = new WeakSet<Text>()
    const collectedRanges: DetectedOmniRange[] = []
    for (const scope of scopes) {
      const walker = this.doc.createTreeWalker(scope, NodeFilter.SHOW_TEXT)
      const textNodes: Text[] = []
      let current = walker.nextNode()
      while (current) {
        /* v8 ignore next -- TreeWalker with SHOW_TEXT only visits Text nodes */
        if (current instanceof Text && current.data.length >= 4 && !seenTextNodes.has(current)) {
          const parent = current.parentElement
          /* v8 ignore next -- Text node inside scope always has parentElement */
          if (parent && !parent.closest(SKIP_SCAN_SELECTOR)) {
            seenTextNodes.add(current)
            textNodes.push(current)
          }
        }
        current = walker.nextNode()
      }

      for (const node of textNodes) {
        OMNI_TOKEN_RE.lastIndex = 0
        const text = node.data
        const matches: Array<{ start: number; end: number; value: string }> = []
        let m: RegExpExecArray | null
        while ((m = OMNI_TOKEN_RE.exec(text)) !== null) {
          matches.push({ start: m.index, end: m.index + m[0].length, value: m[0] })
        }
        if (matches.length === 0) continue

        if (supportsCssHighlights) {
          for (const hit of matches) {
            const range = this.doc.createRange()
            range.setStart(node, hit.start)
            range.setEnd(node, hit.end)
            collectedRanges.push({ range, target: hit.value })
          }
        } else {
          this.wrapFallbackAutolinks(node, matches)
        }
      }
    }

    this.detectedRanges = collectedRanges
    if (supportsCssHighlights) {
      const HighlightCtor = (this.win as unknown as {
        Highlight: new (...ranges: Range[]) => unknown
      }).Highlight
      const cssObj = (this.win as unknown as {
        CSS: { highlights: Map<string, unknown> }
      }).CSS
      if (collectedRanges.length > 0) {
        cssObj.highlights.set(HIGHLIGHT_KEY, new HighlightCtor(...collectedRanges.map(r => r.range)))
      } else {
        cssObj.highlights.delete(HIGHLIGHT_KEY)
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

  private supportsCssHighlights(): boolean {
    const w = this.win as unknown as {
      CSS?: { highlights?: Map<string, unknown> }
      Highlight?: unknown
    }
    return Boolean(w.CSS && 'highlights' in w.CSS && typeof w.Highlight === 'function')
  }

  private wrapFallbackAutolinks(
    node: Text,
    matches: Array<{ start: number; end: number; value: string }>,
  ): void {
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
      this.wrappedSpans.push(span)
      frag.appendChild(span)
      cursor = hit.end
    }
    if (cursor < text.length) {
      frag.appendChild(this.doc.createTextNode(text.slice(cursor)))
    }
    parent.replaceChild(frag, node)
  }

  private clearHighlightsAndFallbacks(): void {
    this.detectedRanges = []
    if (this.supportsCssHighlights()) {
      const cssObj = (this.win as unknown as {
        CSS: { highlights: Map<string, unknown> }
      }).CSS
      cssObj.highlights.delete(HIGHLIGHT_KEY)
    }
    for (const span of this.wrappedSpans) {
      if (span.parentNode) {
        span.parentNode.replaceChild(this.doc.createTextNode(span.textContent), span)
      }
    }
    this.wrappedSpans = []
  }

  private resolveTargetAtEvent(ev: MouseEvent, targetEl: Element): string | null {
    const autolink = targetEl.closest<HTMLElement>('.ag-omni-autolink, [data-omni-target]')
    if (autolink) {
      return autolink.getAttribute('data-omni-target') ?? (autolink.textContent.trim() || null)
    }
    const anchor = targetEl.closest<HTMLAnchorElement>('a[href]')
    if (anchor) {
      const href = anchor.getAttribute('href')
      if (href && /^(https?:|file:|\/|[a-z]:\\)/i.test(href)) {
        return href
      }
    }

    if (this.detectedRanges.length === 0) return null
    const caret = this.caretOffsetAtPoint(ev.clientX, ev.clientY)
    if (!caret) return null
    for (const entry of this.detectedRanges) {
      if (entry.range.startContainer !== caret.node) continue
      if (caret.offset >= entry.range.startOffset && caret.offset <= entry.range.endOffset) {
        return entry.target
      }
    }
    return null
  }

  private caretOffsetAtPoint(x: number, y: number): { node: Node; offset: number } | null {
    const docCompat = this.doc as unknown as {
      caretPositionFromPoint?: (px: number, py: number) => { offsetNode: Node; offset: number } | null
      caretRangeFromPoint?: (px: number, py: number) => Range | null
    }
    if (typeof docCompat.caretPositionFromPoint === 'function') {
      const pos = docCompat.caretPositionFromPoint(x, y)
      if (pos) return { node: pos.offsetNode, offset: pos.offset }
    }
    if (typeof docCompat.caretRangeFromPoint === 'function') {
      const r = docCompat.caretRangeFromPoint(x, y)
      if (r) return { node: r.startContainer, offset: r.startOffset }
    }
    return null
  }

  private resolveActivationTarget(rawTarget: string): string {
    const trimmed = rawTarget.trim()
    if (/^localhost:\d{1,5}(?:\/|$)/i.test(trimmed)) {
      return `http://${trimmed}`
    }
    if (/^(?:https?:\/\/|file:\/\/|[a-z]:[\\/]|\/|\\\\)/i.test(trimmed)) {
      return trimmed
    }
    const workspaceRoot = this.getWorkspaceRoot()
    if (!workspaceRoot) return trimmed
    const cleanRel = trimmed.replace(/^(?:\.[\\/])+/, '')
    const root = workspaceRoot.replace(/[\\/]+$/, '')
    const useBackslash = /^[A-Za-z]:[\\/]|\\/.test(root)
    const sep = useBackslash ? '\\' : '/'
    const normalizedRel = useBackslash ? cleanRel.replaceAll('/', '\\') : cleanRel.replaceAll('\\', '/')
    return `${root}${sep}${normalizedRel}`
  }

  private openBuiltin(target: string): void {
    const resolvedTarget = this.resolveActivationTarget(target)
    const detail: OmniOpenDetail = {
      target: resolvedTarget,
      workspaceRoot: this.getWorkspaceRoot(),
    }
    if (this.onOpenPane) {
      this.onOpenPane(detail)
      return
    }
    this.win.dispatchEvent(new CustomEvent('dsh:prism:omni-open', { detail }))
  }

  private async openExternal(target: string): Promise<void> {
    const resolvedTarget = this.resolveActivationTarget(target)
    try {
      await callPrismApi('/prism-api/omni/rpc', {
        method: 'POST',
        body: { action: 'openExternal', target: resolvedTarget },
        doc: this.doc,
      })
    } catch {
      /* blocked schemes/executables fail closed on host */
    }
  }

  private openTargetMenu(x: number, y: number, target: string): void {
    this.closeMenu()
    const menu = this.doc.createElement('div')
    menu.className = 'ag-omni-menu'
    menu.setAttribute('role', 'menu')
    menu.setAttribute('data-testid', 'prism-omni-menu')

    const items: Array<{ label: string; run: () => void }> = [
      {
        label: translatePrism(this.localeCode, 'omniMention'),
        run: () => {
          applyDraftToComposer(`@${target} `, this.doc, true)
        },
      },
      {
        label: translatePrism(this.localeCode, 'omniRevealPath'),
        run: () =>{  this.openBuiltin(target) },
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

    for (const item of items) {
      const btn = this.doc.createElement('button')
      btn.type = 'button'
      btn.className = 'ag-cs-ctx-menu-item'
      btn.textContent = item.label
      btn.addEventListener('click', (ev) => {
        ev.preventDefault()
        ev.stopPropagation()
        this.closeMenu()
        item.run()
      })
      menu.appendChild(btn)
    }

    this.doc.body.appendChild(menu)
    menu.style.left = `${Math.max(8, Math.min(x, (this.win.innerWidth || 1024) - 210))}px`
    menu.style.top = `${Math.max(8, Math.min(y, (this.win.innerHeight || 768) - 170))}px`
    this.menuEl = menu
  }

  private openMermaidMenu(x: number, y: number, svgEl: SVGElement): void {
    this.closeMenu()
    const menu = this.doc.createElement('div')
    menu.className = 'ag-omni-menu'
    menu.setAttribute('role', 'menu')

    const btn = this.doc.createElement('button')
    btn.type = 'button'
    btn.className = 'ag-cs-ctx-menu-item'
    btn.textContent = translatePrism(this.localeCode, 'omniZoomDiagram')
    btn.addEventListener('click', (ev) => {
      ev.preventDefault()
      ev.stopPropagation()
      this.closeMenu()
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
    })
    menu.appendChild(btn)

    this.doc.body.appendChild(menu)
    menu.style.left = `${Math.max(8, Math.min(x, (this.win.innerWidth || 1024) - 210))}px`
    menu.style.top = `${Math.max(8, Math.min(y, (this.win.innerHeight || 768) - 90))}px`
    this.menuEl = menu
  }

  private closeMenu(): void {
    if (this.menuEl) {
      this.menuEl.remove()
      this.menuEl = null
    }
  }
}
