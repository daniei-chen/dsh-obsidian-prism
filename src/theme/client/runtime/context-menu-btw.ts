/**
 * Feature #19 — Conversation Right-Click `/btw` Context Menu Controller.
 * Zero DOM/listener footprint when disabled; preserves Shift+Right-Click native menu.
 * SPDX-License-Identifier: GPL-3.0-only
 * Upstream behavior: Copyright (C) 2026 RMvdesi / Obsidian Prism.
 * Modified 2026-12-12: native target/selection ownership, menu keyboard and lifetime fixes.
 */

import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import { createAnimatedIconSvg, type AnimatedIconName } from './animated-icons.ts'
import {
  applyDraftToComposer,
  findComposerInput,
  formatSelectionBlock,
  isEditableTarget,
} from './prism-api.ts'

/** Configuration options for {@link ContextMenuBtwController}. */
export interface ContextMenuBtwConfig {
  enabled: boolean
  localeCode: PrismLocaleCode
  hasActiveSession: () => boolean
  /** Read the live native session identity; undefined means unavailable and must not be fabricated. */
  getSessionId?: (() => string | undefined) | undefined
  /** Read the already-cached native command directory; this must not start an RPC. */
  hasCommand?: (name: string) => boolean
  doc?: Document | undefined
  win?: Window | undefined
}

const CONVERSATION_TARGET_SELECTOR = [
  '[data-chat-flow]',
  '[data-chat-flow-key]',
  '[data-assistant-markdown]',
  '[data-user-message]',
  '[data-user-bubble]',
  '[data-conversation-scroll]',
  '[data-conversation-content]',
  '[data-message-id]',
  '[data-testid="conversation-view"]',
  '[data-testid="message-list"]',
  '[data-message-role]',
  '.prose',
].join(',')

const SKIP_SPECIALIZED_SELECTOR = [
  '.ag-cs-inline-diff-card',
  '.ag-cs-diff-ctx-menu',
  '.ag-omni-menu',
  '.ag-omni-autolink',
].join(',')

const CONVERSATION_ROOT_SELECTOR = [
  '[data-chat-flow]', '[data-conversation-content]', '[data-conversation-scroll]',
  '[data-testid="conversation-view"]', '[data-testid="message-list"]',
].join(',')

const NATIVE_PANE_SELECTOR = [
  'aside', '[role="dialog"]', '[role="menu"]', '[role="listbox"]',
  '[data-resource-pane]', '[data-sidebar-root]', '[data-slot="sidebar"]',
  '[data-side-panel-focus-scope="true"]', '[data-testid="side-question-panel"]',
  '[data-testid="conversation-row-sidebar"]', '[hidden]', '[inert]', '[aria-hidden="true"]',
].join(',')

const NATIVE_TARGET_SELECTOR = [
  NATIVE_PANE_SELECTOR, SKIP_SPECIALIZED_SELECTOR,
  'input', 'textarea', 'select', '[contenteditable]:not([contenteditable="false"])',
  '[role="textbox"]', '.monaco-editor', '.cm-editor', '[data-composer-root]', '[data-composer-card]',
  'a[href]', 'button', '[role="button"]', 'summary', '[role="option"]',
  '[data-testid="diff-line-count"]', '[data-ag-diff-chip="1"]',
  'img', 'video', 'audio', 'canvas', 'iframe', '.agy-selection-pill',
  '[data-ag-prism-root]', '.agy-overlay', '[data-ag-zh-widget]', '.ag-zh-widget',
].join(',')

const PLUGIN_MENU_SELECTOR = '.ag-cs-ctx-menu, .ag-cs-diff-ctx-menu, .ag-omni-menu'
const CONTEXT_MENU_OPEN_EVENT = 'ag-prism:ctx-open'

interface MenuContext {
  x: number
  y: number
  text: string
  selectedText: string
  source: Element
  route: string
  root: Element | null
  sessionKey: string | null
  sessionEpoch: number
  returnFocus: HTMLElement | null
}

interface SessionSnapshot {
  key: string | null
  epoch: number
  consistent: boolean
}

interface ActiveContextMenu {
  owner: symbol
  close: () => void
  returnFocus: HTMLElement | null
}

/** Same-document exclusivity for plugin-owned menus; native menus never register here. */
const activeContextMenus = new WeakMap<Document, ActiveContextMenu>()

/** Controller managing the conversation right-click `/btw` quick-action menu. */
export class ContextMenuBtwController {
  private enabled = false
  private localeCode: PrismLocaleCode = 'en'
  private hasActiveSession: () => boolean
  private getSessionId?: (() => string | undefined) | undefined
  private hasCommand: (name: string) => boolean
  private readonly doc: Document
  private readonly win: Window
  private attached = false
  private menuEl: HTMLDivElement | null = null
  private toastEl: HTMLDivElement | null = null
  private toastTimer: number | null = null
  private menuContext: MenuContext | null = null
  private menuOwner: symbol | null = null
  private menuObserver: MutationObserver | null = null
  private sessionEpoch = 0
  private lastSessionKey: string | null | undefined = undefined

  private readonly onContextMenu = (ev: MouseEvent): void => {
    /* v8 ignore next -- listener bound only while enabled */
    if (!this.enabled) return
    const target = ev.target instanceof Element ? ev.target : ev.target instanceof Node ? ev.target.parentElement : null
    if (ev.shiftKey || ev.defaultPrevented || target === null || isEditableTarget(target)
      || target.closest(NATIVE_TARGET_SELECTOR) || !target.closest(CONVERSATION_TARGET_SELECTOR)) {
      this.closeMenu()
      return
    }

    const { text, selectedText } = this.readSelectionText(target)
    const session = this.captureSession(target)
    if (!session.consistent) {
      this.closeMenu()
      return
    }
    ev.preventDefault()
    ev.stopPropagation()
    this.openMenu({
      x: ev.clientX,
      y: ev.clientY,
      text,
      selectedText,
      source: target,
      route: this.win.location.href,
      root: this.captureSourceRoot(target),
      sessionKey: session.key,
      sessionEpoch: session.epoch,
      returnFocus: this.captureReturnFocus(),
    })
  }

  private readonly onDismissPointer = (ev: Event): void => {
    if (!this.menuEl) return
    const target = ev.target
    if (target instanceof Node && this.menuEl.contains(target)) return
    this.closeMenu()
  }

  private readonly onKeyDown = (ev: KeyboardEvent): void => {
    const menu = this.menuEl
    const context = this.menuContext
    if (menu === null || context === null || ev.defaultPrevented || ev.isComposing || ev.keyCode === 229
      || ev.ctrlKey || ev.altKey || ev.metaKey || ev.shiftKey) return
    const target = ev.target
    if (target instanceof Node && !menu.contains(target) && target !== this.doc
      && target !== this.doc.body && target !== this.doc.documentElement
      && (!(target instanceof Element) || target.closest(NATIVE_TARGET_SELECTOR)
        || !target.closest(CONVERSATION_TARGET_SELECTOR))) return
    if (ev.key === 'Tab') { this.closeMenu(); return }
    if (ev.key === 'Escape') {
      ev.preventDefault()
      ev.stopPropagation()
      this.closeMenu(true)
      return
    }
    if (!this.isContextCurrent(context)) {
      ev.preventDefault()
      ev.stopPropagation()
      this.closeMenu(true)
      return
    }
    const items = [...menu.querySelectorAll<HTMLButtonElement>('[data-prism-ctx-action]')]
    const active = items.findIndex(item => item === this.doc.activeElement)
    const navigation: Record<string, number> = {
      Home: 0, End: items.length - 1,
      ArrowDown: active < 0 ? 0 : active + 1,
      ArrowUp: active < 0 ? items.length - 1 : active - 1,
    }
    if (Object.hasOwn(navigation, ev.key) && items.length > 0) {
      ev.preventDefault()
      ev.stopPropagation()
      this.setActiveItem(items, navigation[ev.key]!)
    } else if ((ev.key === 'Enter' || ev.key === ' ') && active >= 0) {
      ev.preventDefault()
      ev.stopPropagation()
      items[active]!.click()
    }
  }

  private readonly onDismissScroll = (ev: Event): void => {
    if (ev.target instanceof Node && this.menuEl?.contains(ev.target)) return
    this.closeMenu()
  }

  private readonly onDismissScrollOrBlur = (): void => {
    this.closeMenu()
  }

  private readonly onOtherCtxOpen = (ev: Event): void => {
    const source = (ev as CustomEvent<{ source?: unknown }>).detail?.source
    if (source !== 'btw') this.closeMenu(true)
  }

  constructor(config: ContextMenuBtwConfig) {
    this.doc = config.doc ?? document
    this.win = config.win ?? window
    this.hasActiveSession = config.hasActiveSession
    this.getSessionId = config.getSessionId
    this.hasCommand = config.hasCommand ?? (() => true)
    this.configure(config)
  }

  /**
   * Update controller configuration and attach or detach listeners accordingly.
   * @param config - Partial configuration update.
   */
  configure(config: Partial<ContextMenuBtwConfig>): void {
    const previousLocale = this.localeCode
    if (config.localeCode) this.localeCode = config.localeCode
    if (config.hasActiveSession) this.hasActiveSession = config.hasActiveSession
    if ('getSessionId' in config) this.getSessionId = config.getSessionId
    if (config.hasCommand) this.hasCommand = config.hasCommand
    if (typeof config.enabled === 'boolean') {
      this.enabled = config.enabled
      if (this.enabled) {
        this.attach()
      } else {
        this.destroy()
      }
    }
    const openContext = this.menuContext
    if (openContext !== null) {
      if (!this.isContextCurrent(openContext)) this.closeMenu(true)
      else if (this.localeCode !== previousLocale) this.openMenu(openContext)
    }
  }

  /** Attach the enabled-only context-menu listener; dismissal binds only while open. */
  attach(): void {
    if (!this.enabled || this.attached) return
    this.doc.addEventListener('contextmenu', this.onContextMenu, true)
    this.attached = true
  }

  /** Close any active menu/toast and detach all registered listeners. */
  destroy(): void {
    this.enabled = false
    this.closeMenu(true)
    this.clearToast()
    this.sessionEpoch += 1
    this.lastSessionKey = undefined
    if (!this.attached) return
    this.doc.removeEventListener('contextmenu', this.onContextMenu, true)
    this.attached = false
  }

  private readSelectionText(target: Element): { text: string; selectedText: string } {
    const selection = this.win.getSelection()
    const text = selection?.toString() ?? ''
    const root = target.closest(CONVERSATION_ROOT_SELECTOR) ?? target.closest(CONVERSATION_TARGET_SELECTOR)!
    const endpoints = [selection?.anchorNode, selection?.focusNode].filter((node): node is Node => node != null)
    const belongsToConversation = endpoints.every(node => {
      const element = node instanceof Element ? node : node.parentElement
      return element !== null && root.contains(element) && !element.closest(NATIVE_TARGET_SELECTOR)
    })
    const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null
    const crossesNativeControl = range !== null && [...root.querySelectorAll(NATIVE_TARGET_SELECTOR)]
      .some(element => range.intersectsNode(element))
    if (text.trim() && selection?.isCollapsed !== true && belongsToConversation && !crossesNativeControl) {
      return { text, selectedText: selection?.isCollapsed === false ? text : '' }
    }
    const msg = target.closest(
      '[data-user-bubble], [data-user-message], [data-assistant-markdown], [data-chat-flow-key], [data-message-id]',
    )
    // A message fallback must not collect nested native buttons, editors or resource panes.
    const walker = msg ? this.doc.createTreeWalker(msg, 4) : null
    let fallback = ''
    for (let node = walker?.nextNode(); node; node = walker?.nextNode()) {
      if (!node.parentElement?.closest(NATIVE_TARGET_SELECTOR)) fallback += node.textContent
    }
    return { text: fallback.trim(), selectedText: '' }
  }

  private openMenu(context: MenuContext): void {
    if (this.menuEl !== null && !this.isContextCurrent(context)) {
      this.closeMenu(true)
      return
    }
    this.closeMenu()
    const body = this.doc.body
    if (!this.enabled || body === null || !this.isContextCurrent(context)) return
    const selectionText = context.text
    const menu = this.doc.createElement('div')
    menu.className = 'ag-cs-ctx-menu'
    menu.setAttribute('role', 'menu')
    menu.setAttribute('data-testid', 'prism-context-menu')
    this.markOwnedOverlay(menu)
    menu.addEventListener('mousedown', ev => ev.preventDefault())

    const items: Array<{ id: string; command?: string; icon: AnimatedIconName; label: string; action: () => void }> = [
      {
        id: 'copy',
        icon: 'copy-check',
        label: translatePrism(this.localeCode, 'ctxMenuCopy'),
        action: () => {
          void this.copyText(selectionText)
        },
      },
      {
        id: 'btw',
        command: 'btw',
        icon: 'sparkles-pen',
        label: translatePrism(this.localeCode, 'ctxMenuAskBtw'),
        action: () => { this.insertPrefixedCommand('/btw', selectionText, true) },
      },
      {
        id: 'plan',
        command: 'plan',
        icon: 'layers-stack',
        label: translatePrism(this.localeCode, 'ctxMenuPlanSelection'),
        action: () => { this.insertPrefixedCommand('/plan', selectionText, true) },
      },
      {
        id: 'compact',
        command: 'compact',
        icon: 'zap-bolt',
        label: translatePrism(this.localeCode, 'ctxMenuCompact'),
        action: () => { this.insertPrefixedCommand('/compact', '', false) },
      },
      {
        id: 'learn',
        command: 'learn',
        icon: 'search',
        label: translatePrism(this.localeCode, 'ctxMenuLearn'),
        action: () => { this.insertPrefixedCommand('/learn', context.selectedText, false) },
      },
      {
        id: 'grill-me',
        command: 'grill-me',
        icon: 'alert-triangle',
        label: translatePrism(this.localeCode, 'ctxMenuGrillMe'),
        action: () => { this.insertPrefixedCommand('/grill-me', context.selectedText, false) },
      },
    ]

    for (const item of items) {
      if (item.command !== undefined && !this.hasCommand(item.command)) continue
      const btn = this.doc.createElement('button')
      btn.type = 'button'
      btn.className = 'ag-cs-ctx-menu-item'
      btn.setAttribute('role', 'menuitem')
      btn.setAttribute('data-prism-ctx-action', item.id)
      btn.tabIndex = -1
      const svg = createAnimatedIconSvg(this.doc, item.icon, { size: 13 })
      /* v8 ignore next -- canonical icon name always produces svg */
      if (svg !== null) btn.appendChild(svg)
      btn.appendChild(this.doc.createTextNode(item.label))
      btn.addEventListener('click', (ev) => {
        ev.preventDefault()
        ev.stopPropagation()
        if (!this.enabled || this.menuEl !== menu || !menu.isConnected) return
        if (!this.isContextCurrent(context)) { this.closeMenu(true); return }
        this.closeMenu(true)
        item.action()
      })
      btn.addEventListener('mouseenter', () => {
        if (this.menuEl !== menu) return
        if (!this.isContextCurrent(context)) { this.closeMenu(true); return }
        const items = [...menu.querySelectorAll<HTMLButtonElement>('[data-prism-ctx-action]')]
        this.setActiveItem(items, items.indexOf(btn))
      })
      menu.appendChild(btn)
    }

    const previous = activeContextMenus.get(this.doc)
    if (previous !== undefined) {
      try { previous.close() } catch { /* another menu must not block the newest menu */ }
    }
    body.appendChild(menu)
    this.positionFloating(menu, context.x, context.y)
    this.menuEl = menu
    this.menuContext = context
    this.menuOwner = Symbol('context-menu-btw')
    activeContextMenus.set(this.doc, {
      owner: this.menuOwner,
      close: () => { this.closeMenu(true) },
      returnFocus: context.returnFocus,
    })
    this.doc.addEventListener('pointerdown', this.onDismissPointer, true)
    this.doc.addEventListener('keydown', this.onKeyDown, true)
    this.doc.addEventListener('scroll', this.onDismissScroll, true)
    this.win.addEventListener('blur', this.onDismissScrollOrBlur)
    this.win.addEventListener('resize', this.onDismissScrollOrBlur)
    this.win.addEventListener(CONTEXT_MENU_OPEN_EVENT, this.onOtherCtxOpen)
    this.observeMenuDom(context)
    this.emitContextMenuOpen()
  }

  private captureReturnFocus(): HTMLElement | null {
    const active = this.doc.activeElement
    if (!(active instanceof HTMLElement) || active === this.doc.body || active === this.doc.documentElement) {
      return null
    }
    if (active.closest(PLUGIN_MENU_SELECTOR)) {
      const opener = activeContextMenus.get(this.doc)?.returnFocus ?? null
      return opener?.isConnected && !opener.closest(PLUGIN_MENU_SELECTOR) ? opener : null
    }
    return active
  }

  private readSessionId(): string | null {
    if (this.getSessionId === undefined) return null
    try {
      const value = this.getSessionId()
      return typeof value === 'string' && value.length > 0 ? value : null
    } catch {
      return null
    }
  }

  private readSourceSessionId(source: Element): string | null {
    const value = source.closest('[data-conversation-session]')?.getAttribute('data-conversation-session')
    return value !== null && value !== undefined && value.length > 0 ? value : null
  }

  private captureSourceRoot(source: Element): Element | null {
    return source.closest('[data-conversation-session]') ?? source.closest(CONVERSATION_ROOT_SELECTOR)
  }

  private captureSession(source: Element): SessionSnapshot {
    const activeId = this.readSessionId()
    const sourceId = this.readSourceSessionId(source)
    const key = activeId === null && sourceId === null ? null : JSON.stringify([activeId, sourceId])
    const consistent = activeId === null || sourceId === null || activeId === sourceId
    if (this.lastSessionKey !== undefined && this.lastSessionKey !== key) this.sessionEpoch += 1
    this.lastSessionKey = key
    return { key, epoch: this.sessionEpoch, consistent }
  }

  private isContextCurrent(context: MenuContext): boolean {
    if (!this.enabled || !context.source.isConnected
      || context.route !== this.win.location.href
      || this.captureSourceRoot(context.source) !== context.root
      || context.source.closest(NATIVE_TARGET_SELECTOR) !== null) return false
    const session = this.captureSession(context.source)
    return session.consistent && session.key === context.sessionKey && session.epoch === context.sessionEpoch
  }

  private observeMenuDom(context: MenuContext): void {
    if (typeof MutationObserver !== 'function' || this.doc.body === null) return
    const observer = new MutationObserver((records) => {
      if (this.menuEl === null || this.menuContext !== context) return
      for (const record of records) {
        if (!this.isContextCurrent(context)) { this.closeMenu(true); return }
        if (record.type !== 'childList') continue
        for (const node of record.addedNodes) {
          if (node === this.menuEl) continue
          if (node instanceof Element
            && (node.matches(PLUGIN_MENU_SELECTOR) || node.querySelector(PLUGIN_MENU_SELECTOR) !== null)) {
            this.closeMenu(true)
            return
          }
        }
      }
    })
    const sessionRoot = context.source.closest('[data-conversation-session]')
    const conversationRoot = context.source.closest(CONVERSATION_ROOT_SELECTOR)
    const targets = new Map<Node, { childList: boolean; attributes: boolean }>()
    const addTarget = (node: Node | null, childList: boolean, attributes: boolean): void => {
      if (node === null) return
      const current = targets.get(node) ?? { childList: false, attributes: false }
      current.childList ||= childList
      current.attributes ||= attributes
      targets.set(node, current)
    }
    addTarget(this.doc.body, true, false)
    addTarget(sessionRoot, true, true)
    addTarget(conversationRoot, true, true)
    addTarget(context.source, false, true)
    addTarget(context.source.parentElement, true, false)
    for (const [target, options] of targets) {
      const observerOptions: MutationObserverInit = {}
      if (options.childList) observerOptions.childList = true
      if (options.attributes) {
        observerOptions.attributes = true
        observerOptions.attributeFilter = ['data-conversation-session', 'hidden', 'inert', 'aria-hidden']
      }
      observer.observe(target, observerOptions)
    }
    this.menuObserver = observer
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
      this.win.dispatchEvent(new EventCtor(CONTEXT_MENU_OPEN_EVENT, { detail: { source: 'btw' } }))
    } catch { /* optional cross-menu notification */ }
  }

  private releaseMenu(): void {
    const owner = this.menuOwner
    if (owner === null) return
    this.menuOwner = null
    if (activeContextMenus.get(this.doc)?.owner === owner) activeContextMenus.delete(this.doc)
  }

  private focusReturnTarget(element: HTMLElement | null): void {
    if (element === null || !element.isConnected || element.closest(PLUGIN_MENU_SELECTOR) !== null) return
    try { element.focus({ preventScroll: true }) } catch { /* focus may be unavailable */ }
  }

  private setActiveItem(items: HTMLButtonElement[], index: number): void {
    const active = ((index % items.length) + items.length) % items.length
    items.forEach((item, i) => {
      item.tabIndex = i === active ? 0 : -1
      if (i === active) item.setAttribute('data-active', '1')
      else item.removeAttribute('data-active')
    })
    items[active]?.focus({ preventScroll: true })
  }

  private markOwnedOverlay(element: HTMLElement): void {
    element.setAttribute('data-ag-prism-root', '')
    element.setAttribute('translate', 'no')
    element.setAttribute('data-no-translate', 'true')
    element.setAttribute('data-ag-localization-skip', 'true')
    element.setAttribute('data-agy-no-translate', 'true')
    element.setAttribute('data-antigravity-zh-skip', '1')
    element.setAttribute('data-ag-no-i18n', '1')
  }

  private positionFloating(el: HTMLElement, x: number, y: number): void {
    const margin = 8
    const vw = this.win.innerWidth || 1024
    const vh = this.win.innerHeight || 768
    const rect = el.getBoundingClientRect()
    const w = rect.width || 210
    const h = rect.height || 220
    const left = Math.max(margin, Math.min(x, vw - w - margin))
    const top = Math.max(margin, Math.min(y, vh - h - margin))
    el.style.left = `${left}px`
    el.style.top = `${top}px`
  }

  private insertPrefixedCommand(
    command: string,
    selectionText: string,
    requiresSelection: boolean,
  ): void {
    if (!this.hasCommand(command.slice(1))) {
      this.showToast(translatePrism(this.localeCode, 'ctxToastCommandUnavailable'))
      return
    }
    if (!this.hasActiveSession()) {
      this.showToast(translatePrism(this.localeCode, 'ctxToastNoSession'))
      return
    }
    const composer = findComposerInput(this.doc)
    if (composer === null || !composer.isConnected || composer.closest(NATIVE_PANE_SELECTOR)
      || composer.closest('[aria-disabled="true"], [contenteditable="false"]')
      || composer.matches(':disabled, [readonly]')) return
    const composerDraft = (composer instanceof HTMLTextAreaElement ? composer.value : composer.textContent) ?? ''
    const hasDraft = composerDraft.trim().length > 0
      || this.doc.querySelector('[data-composer-card][data-has-draft="true"], [data-composer-draft="true"]') !== null
    if (hasDraft) {
      this.showToast(translatePrism(this.localeCode, 'ctxToastDraftNotEmpty'))
      return
    }
    const block = formatSelectionBlock(selectionText)
    if (requiresSelection || block) {
      if (!block) {
        this.showToast(translatePrism(this.localeCode, 'ctxToastEmptySelection'))
        return
      }
      applyDraftToComposer(`${command} ${block}\n\n`, this.doc, true)
      return
    }
    applyDraftToComposer(command, this.doc, true)
  }

  private async copyText(text: string): Promise<void> {
    if (!text.trim()) {
      this.showToast(translatePrism(this.localeCode, 'ctxToastEmptySelection'))
      return
    }
    try {
      await this.win.navigator.clipboard.writeText(text)
    } catch {
      /* ignore headless clipboard errors */
    }
  }

  private showToast(message: string): void {
    this.clearToast()
    const toast = this.doc.createElement('div')
    toast.className = 'ag-cs-ctx-toast'
    toast.setAttribute('role', 'status')
    toast.setAttribute('aria-live', 'polite')
    toast.setAttribute('data-testid', 'prism-ctx-toast')
    this.markOwnedOverlay(toast)
    toast.textContent = message
    this.doc.body.appendChild(toast)
    this.toastEl = toast
    this.toastTimer = this.win.setTimeout(() => {
      this.clearToast()
    }, 2600)
  }

  private clearToast(): void {
    if (this.toastTimer !== null) {
      this.win.clearTimeout(this.toastTimer)
      this.toastTimer = null
    }
    if (this.toastEl) {
      this.toastEl.remove()
      this.toastEl = null
    }
  }

  private closeMenu(restoreFocus = false): void {
    const context = this.menuContext
    const menu = this.menuEl
    this.menuObserver?.disconnect()
    this.menuObserver = null
    if (menu !== null || context !== null) {
      this.doc.removeEventListener('pointerdown', this.onDismissPointer, true)
      this.doc.removeEventListener('keydown', this.onKeyDown, true)
      this.doc.removeEventListener('scroll', this.onDismissScroll, true)
      this.win.removeEventListener('blur', this.onDismissScrollOrBlur)
      this.win.removeEventListener('resize', this.onDismissScrollOrBlur)
      this.win.removeEventListener(CONTEXT_MENU_OPEN_EVENT, this.onOtherCtxOpen)
      menu?.remove()
    }
    this.releaseMenu()
    this.menuEl = null
    this.menuContext = null
    if (restoreFocus) this.focusReturnTarget(context?.returnFocus ?? null)
  }
}
