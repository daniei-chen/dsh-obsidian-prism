/**
 * Feature #19 — Conversation Right-Click `/btw` Context Menu Controller.
 * Zero DOM/listener footprint when disabled; preserves Shift+Right-Click native menu.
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

/** Controller managing the conversation right-click `/btw` quick-action menu. */
export class ContextMenuBtwController {
  private enabled = false
  private localeCode: PrismLocaleCode = 'en'
  private hasActiveSession: () => boolean
  private hasCommand: (name: string) => boolean
  private readonly doc: Document
  private readonly win: Window
  private attached = false
  private menuEl: HTMLDivElement | null = null
  private toastEl: HTMLDivElement | null = null
  private toastTimer: number | null = null

  private readonly onContextMenu = (ev: MouseEvent): void => {
    /* v8 ignore next -- listener bound only while enabled */
    if (!this.enabled) return
    if (ev.shiftKey) return
    const target = ev.target
    if (!(target instanceof Element)) return
    if (isEditableTarget(target)) return
    if (target.closest(SKIP_SPECIALIZED_SELECTOR)) return
    if (!target.closest(CONVERSATION_TARGET_SELECTOR)) return

    ev.preventDefault()
    ev.stopPropagation()

    const selectionText = this.readSelectionText(target)
    this.openMenu(ev.clientX, ev.clientY, selectionText)
  }

  private readonly onDismissPointer = (ev: Event): void => {
    if (!this.menuEl) return
    const target = ev.target
    if (target instanceof Node && this.menuEl.contains(target)) return
    this.closeMenu()
  }

  private readonly onKeyDown = (ev: KeyboardEvent): void => {
    if (ev.key === 'Escape') {
      this.closeMenu()
    }
  }

  private readonly onDismissScrollOrBlur = (): void => {
    this.closeMenu()
  }

  constructor(config: ContextMenuBtwConfig) {
    this.doc = config.doc ?? document
    this.win = config.win ?? window
    this.hasActiveSession = config.hasActiveSession
    this.hasCommand = config.hasCommand ?? (() => true)
    this.configure(config)
  }

  /**
   * Update controller configuration and attach or detach listeners accordingly.
   * @param config - Partial configuration update.
   */
  configure(config: Partial<ContextMenuBtwConfig>): void {
    if (config.localeCode) this.localeCode = config.localeCode
    if (config.hasActiveSession) this.hasActiveSession = config.hasActiveSession
    if (config.hasCommand) this.hasCommand = config.hasCommand
    if (typeof config.enabled === 'boolean') {
      this.enabled = config.enabled
      if (this.enabled) {
        this.attach()
      } else {
        this.destroy()
      }
    }
  }

  /** Attach capture-phase context-menu and dismissal listeners to the document. */
  attach(): void {
    if (!this.enabled || this.attached) return
    this.doc.addEventListener('contextmenu', this.onContextMenu, true)
    this.doc.addEventListener('pointerdown', this.onDismissPointer, true)
    this.doc.addEventListener('keydown', this.onKeyDown, true)
    this.win.addEventListener('blur', this.onDismissScrollOrBlur)
    this.doc.addEventListener('scroll', this.onDismissScrollOrBlur, true)
    this.attached = true
  }

  /** Close any active menu/toast and detach all registered listeners. */
  destroy(): void {
    this.closeMenu()
    this.clearToast()
    if (!this.attached) return
    this.doc.removeEventListener('contextmenu', this.onContextMenu, true)
    this.doc.removeEventListener('pointerdown', this.onDismissPointer, true)
    this.doc.removeEventListener('keydown', this.onKeyDown, true)
    this.win.removeEventListener('blur', this.onDismissScrollOrBlur)
    this.doc.removeEventListener('scroll', this.onDismissScrollOrBlur, true)
    this.attached = false
  }

  private readSelectionText(target: Element): string {
    const sel = this.win.getSelection()?.toString() ?? ''
    if (sel.trim().length > 0) return sel
    const msg = target.closest(
      '[data-user-bubble], [data-user-message], [data-assistant-markdown], [data-chat-flow-key], [data-message-id]',
    )
    return msg ? msg.textContent.trim() : ''
  }

  private openMenu(clientX: number, clientY: number, selectionText: string): void {
    this.closeMenu()
    const menu = this.doc.createElement('div')
    menu.className = 'ag-cs-ctx-menu'
    menu.setAttribute('role', 'menu')
    menu.setAttribute('data-testid', 'prism-context-menu')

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
        action: () =>{  this.insertPrefixedCommand('/btw', selectionText, true) },
      },
      {
        id: 'plan',
        command: 'plan',
        icon: 'layers-stack',
        label: translatePrism(this.localeCode, 'ctxMenuPlanSelection'),
        action: () =>{  this.insertPrefixedCommand('/plan', selectionText, true) },
      },
      {
        id: 'compact',
        command: 'compact',
        icon: 'zap-bolt',
        label: translatePrism(this.localeCode, 'ctxMenuCompact'),
        action: () =>{  this.insertPrefixedCommand('/compact', '', false) },
      },
      {
        id: 'learn',
        command: 'learn',
        icon: 'search',
        label: translatePrism(this.localeCode, 'ctxMenuLearn'),
        action: () =>{  this.insertPrefixedCommand('/learn', '', false) },
      },
      {
        id: 'grill-me',
        command: 'grill-me',
        icon: 'alert-triangle',
        label: translatePrism(this.localeCode, 'ctxMenuGrillMe'),
        action: () =>{  this.insertPrefixedCommand('/grill-me', '', false) },
      },
    ]

    for (const item of items) {
      if (item.command !== undefined && !this.hasCommand(item.command)) continue
      const btn = this.doc.createElement('button')
      btn.type = 'button'
      btn.className = 'ag-cs-ctx-menu-item'
      btn.setAttribute('role', 'menuitem')
      btn.setAttribute('data-prism-ctx-action', item.id)
      const svg = createAnimatedIconSvg(this.doc, item.icon, { size: 13 })
      /* v8 ignore next -- canonical icon name always produces svg */
      if (svg !== null) btn.appendChild(svg)
      btn.appendChild(this.doc.createTextNode(item.label))
      btn.addEventListener('click', (ev) => {
        ev.preventDefault()
        ev.stopPropagation()
        this.closeMenu()
        item.action()
      })
      menu.appendChild(btn)
    }

    this.doc.body.appendChild(menu)
    this.positionFloating(menu, clientX, clientY)
    this.menuEl = menu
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
    const composerDraft = composer === null
      ? ''
      : composer instanceof HTMLTextAreaElement ? composer.value : composer.textContent
    const hasDraft = composerDraft.trim().length > 0
      || this.doc.querySelector('[data-composer-card][data-has-draft="true"], [data-composer-draft="true"]') !== null
    if (hasDraft) {
      this.showToast(translatePrism(this.localeCode, 'ctxToastDraftNotEmpty'))
      return
    }
    if (requiresSelection) {
      const block = formatSelectionBlock(selectionText)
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
    toast.setAttribute('data-testid', 'prism-ctx-toast')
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

  private closeMenu(): void {
    if (this.menuEl) {
      this.menuEl.remove()
      this.menuEl = null
    }
  }
}
