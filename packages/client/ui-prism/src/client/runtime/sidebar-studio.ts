/**
 * Feature #21a — Sidebar Studio / Chat Mode Beta Controller.
 * Zero DOM/listener/attribute footprint when disabled (`sidebarStudio === 'off'`).
 * Provides Code | Chat + BETA dock, Pure / Spark policies, folders (<=64),
 * search/pin/rename/archive, DeepSeek Whale landing & localized starter chips,
 * and lossless restoration when switched back to `code` or `off`.
 */

import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import { WHALE_BODY_PATH } from '../ui/PrismWhaleEmblem.tsx'
import { createAnimatedIconSvg } from './animated-icons.ts'
import { applyDraftToComposer, callPrismApi } from './prism-api.ts'

/** Active workspace mode (`code` IDE mode or `chat` studio mode). */
export type StudioMode = 'code' | 'chat'
/** Chat session policy used inside Chat Studio mode (`pure` or `spark`). */
export type StudioChatPolicy = 'pure' | 'spark'

/** Folder descriptor managed by Sidebar Chat Studio. */
export interface StudioFolder {
  id: string
  name: string
}

/** Client-side mirror of Sidebar Chat Studio persisted state. */
export interface StudioState {
  mode: StudioMode
  chatPolicy: StudioChatPolicy
  folders: StudioFolder[]
  assignments: Record<string, string>
  pinned: Record<string, boolean>
  archived: Record<string, boolean>
  customTitles: Record<string, string>
}

/** Configuration options for {@link SidebarStudioController}. */
export interface SidebarStudioConfig {
  enabled: boolean
  localeCode: PrismLocaleCode
  onNewChat?: (() => void) | undefined
  doc?: Document | undefined
  win?: Window | undefined
}

const STUDIO_MAX_FOLDERS = 64
const SVG_NS = 'http://www.w3.org/2000/svg'

const DEFAULT_STUDIO_STATE: StudioState = {
  mode: 'code',
  chatPolicy: 'pure',
  folders: [],
  assignments: {},
  pinned: {},
  archived: {},
  customTitles: {},
}

/** Controller rendering the dual Code/Chat workspace switcher, folders, and chat landing overlay. */
export class SidebarStudioController {
  private enabled = false
  private localeCode: PrismLocaleCode = 'en'
  private onNewChat?: (() => void) | undefined
  private readonly doc: Document
  private readonly win: Window
  private attached = false
  private stateLoaded = false
  private state: StudioState = { ...DEFAULT_STUDIO_STATE }
  private searchQuery = ''
  private activeFolderFilter = 'all'
  private dockEl: HTMLDivElement | null = null
  private dockControls: {
    codeBtn: HTMLButtonElement
    chatBtn: HTMLButtonElement
    noticeEl: HTMLDivElement | null
  } | null = null
  private panelEl: HTMLDivElement | null = null
  private panelSignature: string | null = null
  private panelSearchInput: HTMLInputElement | null = null
  private landingEl: HTMLDivElement | null = null
  private landingSignature: string | null = null
  private observer: MutationObserver | null = null
  private syncTimer: number | null = null
  private readonly originalRowState = new Map<HTMLElement, { title: string; hidden: boolean }>()
  private readonly rowActionControls = new WeakMap<HTMLElement, {
    pinBtn: HTMLButtonElement
    archBtn: HTMLButtonElement
    renameBtn: HTMLButtonElement
    folderSelect: HTMLSelectElement
    folderSignature: string
  }>()

  constructor(config: SidebarStudioConfig) {
    this.doc = config.doc ?? document
    this.win = config.win ?? window
    this.onNewChat = config.onNewChat
    this.configure(config)
  }

  /**
   * Apply configuration updates and manage observer attachment and rendering.
   * @param config - Partial configuration update.
   */
  configure(config: Partial<SidebarStudioConfig>): void {
    if (config.localeCode) this.localeCode = config.localeCode
    if (config.onNewChat) this.onNewChat = config.onNewChat
    if (typeof config.enabled === 'boolean') {
      this.enabled = config.enabled
      if (this.enabled) {
        this.attach()
        void this.loadStateOnce()
        this.render()
      } else {
        this.destroy()
      }
    } else if (this.enabled) {
      this.render()
    }
  }

  /**
   * Return the current in-memory Sidebar Studio state snapshot.
   * @returns Current {@link StudioState}.
   */
  getState(): StudioState {
    return this.state
  }

  /**
   * Switch between `code` and `chat` workspace modes and persist to the host.
   * @param mode - Target workspace mode.
   */
  setMode(mode: StudioMode): void {
    this.state = { ...this.state, mode }
    this.persistPatch('set-mode', {
      mode,
      chatKind: this.state.chatPolicy === 'spark' ? 'spark' : 'knowledge',
    })
    this.render()
  }

  /**
   * Switch Chat Studio policy (`pure` or `spark`) and persist to the host.
   * @param chatPolicy - Target chat policy.
   */
  setChatPolicy(chatPolicy: StudioChatPolicy): void {
    this.state = { ...this.state, chatPolicy }
    this.persistPatch('set-chat-kind', {
      chatKind: chatPolicy === 'spark' ? 'spark' : 'knowledge',
    })
    this.render()
  }

  /**
   * Create a new Chat Studio folder if non-blank and within the folder limit.
   * @param name - Display name for the new folder.
   */
  createFolder(name: string): void {
    const trimmed = name.trim()
    if (!trimmed || this.state.folders.length >= STUDIO_MAX_FOLDERS) return
    const id = `fld-${Date.now().toString(36)}`
    this.state = {
      ...this.state,
      folders: [...this.state.folders, { id, name: trimmed }],
    }
    this.persistPatch('create-folder', {
      name: trimmed,
      kind: this.state.chatPolicy === 'spark' ? 'spark' : 'knowledge',
    })
    this.render()
  }

  /**
   * Toggle pinned state for a session row and persist the change.
   * @param sessionId - Target session identifier.
   */
  togglePin(sessionId: string): void {
    const pinned = { ...this.state.pinned }
    const nextPinned = !pinned[sessionId]
    if (nextPinned) {
      pinned[sessionId] = true
    } else {
      Reflect.deleteProperty(pinned, sessionId)
    }
    this.state = { ...this.state, pinned }
    this.persistPatch('update-session-meta', { sessionId, pinned: nextPinned })
    this.render()
  }

  /**
   * Toggle archived state for a session row and persist the change.
   * @param sessionId - Target session identifier.
   */
  toggleArchive(sessionId: string): void {
    const archived = { ...this.state.archived }
    const nextArchived = !archived[sessionId]
    if (nextArchived) {
      archived[sessionId] = true
    } else {
      Reflect.deleteProperty(archived, sessionId)
    }
    this.state = { ...this.state, archived }
    this.persistPatch('update-session-meta', { sessionId, archived: nextArchived })
    this.render()
  }

  /**
   * Set or clear a custom display title override for a session row.
   * @param sessionId - Target session identifier.
   * @param title - Custom title text, or blank to restore original title.
   */
  renameSession(sessionId: string, title: string): void {
    const customTitles = { ...this.state.customTitles }
    const trimmed = title.trim()
    if (trimmed) {
      customTitles[sessionId] = trimmed
    } else {
      Reflect.deleteProperty(customTitles, sessionId)
    }
    this.state = { ...this.state, customTitles }
    this.persistPatch('update-session-meta', { sessionId, customTitle: trimmed })
    this.render()
  }

  /**
   * Assign a session to a folder or clear its assignment when blank.
   * @param sessionId - Target session identifier.
   * @param folderId - Destination folder ID or empty string.
   */
  assignFolder(sessionId: string, folderId: string): void {
    const assignments = { ...this.state.assignments }
    if (folderId) {
      assignments[sessionId] = folderId
    } else {
      Reflect.deleteProperty(assignments, sessionId)
    }
    this.state = { ...this.state, assignments }
    this.persistPatch('assign-session', { sessionId, folderId })
    this.render()
  }

  /** Attach the sidebar mutation observer to synchronize Studio UI updates. */
  attach(): void {
    if (!this.enabled || this.attached) return
    this.observer = new MutationObserver((mutations) => {
      if (mutations.every(m => this.isSelfOwnedNode(m.target))) return
      this.scheduleRender()
    })
    this.observer.observe(this.doc.body, { childList: true, subtree: true })
    this.attached = true
  }

  /** Tear down Studio DOM nodes, restore session rows losslessly, and disconnect observers. */
  destroy(): void {
    if (this.syncTimer !== null) {
      this.win.clearTimeout(this.syncTimer)
      this.syncTimer = null
    }
    if (this.observer) {
      this.observer.disconnect()
      this.observer = null
    }
    this.restoreRowsLosslessly()
    if (this.dockEl) {
      this.dockEl.remove()
      this.dockEl = null
    }
    this.dockControls = null
    if (this.panelEl) {
      this.panelEl.remove()
      this.panelEl = null
    }
    this.panelSignature = null
    this.panelSearchInput = null
    if (this.landingEl) {
      this.landingEl.remove()
      this.landingEl = null
    }
    this.landingSignature = null
    const html = this.doc.documentElement
    html.removeAttribute('data-ag-prism-mode')
    html.removeAttribute('data-ag-prism-chat-policy')
    this.attached = false
  }

  private async loadStateOnce(): Promise<void> {
    if (this.stateLoaded) return
    this.stateLoaded = true
    try {
      const loaded = await callPrismApi<{
        mode?: StudioMode
        activeChatKind?: 'knowledge' | 'spark'
        folders?: StudioFolder[]
        assignments?: Record<string, string>
        sessionMeta?: Record<string, { pinned?: boolean; archived?: boolean; customTitle?: string }>
      }>('/prism-api/studio/rpc', {
        method: 'POST',
        body: { action: 'get-state' },
        doc: this.doc,
      })
      if (!this.enabled) return
      const pinned: Record<string, boolean> = {}
      const archived: Record<string, boolean> = {}
      const customTitles: Record<string, string> = {}
      for (const [sid, meta] of Object.entries(loaded.sessionMeta ?? {})) {
        if (meta.pinned) pinned[sid] = true
        if (meta.archived) archived[sid] = true
        if (typeof meta.customTitle === 'string' && meta.customTitle) {
          customTitles[sid] = meta.customTitle
        }
      }
      this.state = {
        mode: loaded.mode === 'chat' ? 'chat' : 'code',
        chatPolicy: loaded.activeChatKind === 'spark' ? 'spark' : 'pure',
        folders: Array.isArray(loaded.folders) ? loaded.folders : [],
        assignments: loaded.assignments ?? {},
        pinned,
        archived,
        customTitles,
      }
      this.render()
    } catch {
      /* keep local default state */
    }
  }

  private persistPatch(action: string, params: Record<string, unknown>): void {
    void callPrismApi('/prism-api/studio/rpc', {
      method: 'POST',
      body: { action, params },
      doc: this.doc,
    }).catch(() => undefined)
  }

  private isSelfOwnedNode(node: Node | null): boolean {
    if (!node) return false
    const el = node.nodeType === 1 ? (node as HTMLElement) : node.parentElement
    if (!el) return false
    if (this.dockEl?.contains(el)) return true
    if (this.panelEl?.contains(el)) return true
    if (this.landingEl?.contains(el)) return true
    return el.closest('.ag-prism-row-actions') !== null
  }

  private scheduleRender(): void {
    if (!this.enabled || this.syncTimer !== null) return
    this.syncTimer = this.win.setTimeout(() => {
      this.syncTimer = null
      this.render()
    }, 60)
  }

  private findSidebarHost(): HTMLElement | null {
    return (
      this.doc.querySelector<HTMLElement>('[data-sidebar-root]')
      ?? this.doc.querySelector<HTMLElement>('[data-testid="sidebar-root"]')
      ?? this.doc.querySelector<HTMLElement>('aside')
      ?? this.doc.querySelector<HTMLElement>('[data-testid="sidebar"]')
    )
  }

  /** Render or synchronize the Studio dock, folder panel, row enhancements, and chat landing page. */
  render(): void {
    if (!this.enabled) return
    if (this.observer) {
      this.observer.takeRecords()
      this.observer.disconnect()
    }
    try {
      const html = this.doc.documentElement
      html.setAttribute('data-ag-prism-mode', this.state.mode)

      const sidebar = this.findSidebarHost()
      if (sidebar) {
        this.renderDock(sidebar)
        if (this.state.mode === 'chat') {
          html.setAttribute('data-ag-prism-chat-policy', this.state.chatPolicy)
          this.renderChatPanel(sidebar)
          this.enhanceSessionRows(sidebar)
        } else {
          html.removeAttribute('data-ag-prism-chat-policy')
          this.panelEl?.remove()
          this.panelEl = null
          this.panelSignature = null
          this.panelSearchInput = null
          this.restoreRowsLosslessly()
        }
      }

      if (this.state.mode === 'chat') {
        this.renderLandingIfHero()
      } else {
        this.landingEl?.remove()
        this.landingEl = null
        this.landingSignature = null
      }
    } finally {
      if (this.observer && this.attached) {
        this.observer.takeRecords()
        this.observer.observe(this.doc.body, { childList: true, subtree: true })
      }
    }
  }

  private renderDock(sidebar: HTMLElement): void {
    if (!this.dockEl || !sidebar.contains(this.dockEl) || !this.dockControls) {
      this.dockEl?.remove()
      const dock = this.doc.createElement('div')
      dock.className = 'ag-prism-mode-dock'
      dock.setAttribute('data-testid', 'prism-studio-mode-dock')

      const bar = this.doc.createElement('div')
      bar.className = 'ag-prism-mode-dock-row'

      const codeBtn = this.doc.createElement('button')
      codeBtn.type = 'button'
      codeBtn.className = 'ag-prism-mode-btn'
      codeBtn.setAttribute('data-studio-mode', 'code')
      codeBtn.addEventListener('click', () => { this.setMode('code') })
      bar.appendChild(codeBtn)

      const chatBtn = this.doc.createElement('button')
      chatBtn.type = 'button'
      chatBtn.className = 'ag-prism-mode-btn'
      chatBtn.setAttribute('data-studio-mode', 'chat')
      chatBtn.addEventListener('click', () => { this.setMode('chat') })
      bar.appendChild(chatBtn)

      const betaBadge = this.doc.createElement('span')
      betaBadge.className = 'ag-prism-studio-beta-badge'
      betaBadge.setAttribute('data-testid', 'prism-studio-beta-badge')
      betaBadge.textContent = 'BETA'
      bar.appendChild(betaBadge)

      dock.appendChild(bar)
      sidebar.prepend(dock)
      this.dockEl = dock
      this.dockControls = { codeBtn, chatBtn, noticeEl: null }
    }

    const dock = this.dockEl
    const controls = this.dockControls
    const codePressed = this.state.mode === 'code' ? 'true' : 'false'
    const chatPressed = this.state.mode === 'chat' ? 'true' : 'false'
    const codeText = translatePrism(this.localeCode, 'studioModeCode')
    const chatText = translatePrism(this.localeCode, 'studioModeChat')

    if (controls.codeBtn.getAttribute('aria-pressed') !== codePressed) {
      controls.codeBtn.setAttribute('aria-pressed', codePressed)
    }
    if (controls.codeBtn.textContent !== codeText) {
      controls.codeBtn.textContent = codeText
    }
    if (controls.chatBtn.getAttribute('aria-pressed') !== chatPressed) {
      controls.chatBtn.setAttribute('aria-pressed', chatPressed)
    }
    if (controls.chatBtn.textContent !== chatText) {
      controls.chatBtn.textContent = chatText
    }

    if (this.state.mode === 'chat') {
      const noticeText = translatePrism(this.localeCode, 'studioBetaNotice')
      if (!controls.noticeEl || !dock.contains(controls.noticeEl)) {
        const notice = this.doc.createElement('div')
        notice.className = 'ag-prism-studio-beta-notice'
        dock.appendChild(notice)
        controls.noticeEl = notice
      }
      if (controls.noticeEl.textContent !== noticeText) {
        controls.noticeEl.textContent = noticeText
      }
    } else if (controls.noticeEl) {
      controls.noticeEl.remove()
      controls.noticeEl = null
    }
  }

  private renderChatPanel(sidebar: HTMLElement): void {
    if (!this.panelEl || !sidebar.contains(this.panelEl)) {
      this.panelEl?.remove()
      const panel = this.doc.createElement('div')
      panel.className = 'ag-prism-studio-panel'
      panel.setAttribute('data-testid', 'prism-studio-chat-panel')
      /* v8 ignore else -- renderDock always creates dockEl before renderChatPanel */
      if (this.dockEl) {
        this.dockEl.insertAdjacentElement('afterend', panel)
      } else {
        sidebar.prepend(panel)
      }
      this.panelEl = panel
      this.panelSignature = null
      this.panelSearchInput = null
    }

    const sig = [
      this.localeCode,
      this.state.chatPolicy,
      this.activeFolderFilter,
      this.onNewChat ? '1' : '0',
      this.state.folders.length >= STUDIO_MAX_FOLDERS ? '1' : '0',
      this.state.folders.map(f => `${f.id}:${f.name}`).join(','),
    ].join('|')
    if (this.panelSignature === sig) {
      if (this.panelSearchInput && this.panelSearchInput.value !== this.searchQuery) {
        this.panelSearchInput.value = this.searchQuery
      }
      return
    }
    this.panelSignature = sig

    const panel = this.panelEl
    panel.replaceChildren()

    const topRow = this.doc.createElement('div')
    topRow.className = 'ag-prism-studio-controls'

    for (const policy of ['pure', 'spark'] as const) {
      const pBtn = this.doc.createElement('button')
      pBtn.type = 'button'
      pBtn.className = 'ag-prism-studio-policy-btn'
      pBtn.setAttribute('data-studio-policy', policy)
      pBtn.setAttribute('aria-pressed', this.state.chatPolicy === policy ? 'true' : 'false')
      pBtn.textContent = translatePrism(
        this.localeCode,
        policy === 'pure' ? 'studioPolicyPure' : 'studioPolicySpark',
      )
      pBtn.addEventListener('click', () =>{  this.setChatPolicy(policy) })
      topRow.appendChild(pBtn)
    }

    if (this.onNewChat) {
      const newBtn = this.doc.createElement('button')
      newBtn.type = 'button'
      newBtn.className = 'ag-prism-studio-new-btn'
      const newIcon = createAnimatedIconSvg(this.doc, 'sparkles-pen', { size: 12 })
      /* v8 ignore next -- sparkles-pen is always valid */
      if (newIcon !== null) newBtn.appendChild(newIcon)
      newBtn.appendChild(this.doc.createTextNode(translatePrism(this.localeCode, 'studioNewChatBtn')))
      newBtn.addEventListener('click', () => this.onNewChat?.())
      topRow.appendChild(newBtn)
    }
    panel.appendChild(topRow)

    const searchInput = this.doc.createElement('input')
    searchInput.type = 'search'
    searchInput.className = 'ag-prism-studio-search'
    searchInput.placeholder = translatePrism(this.localeCode, 'studioSearchPlaceholder')
    searchInput.value = this.searchQuery
    searchInput.addEventListener('input', () => {
      this.searchQuery = searchInput.value
      this.enhanceSessionRows(sidebar)
    })
    panel.appendChild(searchInput)
    this.panelSearchInput = searchInput

    const filterRow = this.doc.createElement('div')
    filterRow.className = 'ag-prism-studio-filters'
    const filters: Array<{ id: string; label: string }> = [
      { id: 'all', label: translatePrism(this.localeCode, 'studioAllChats') },
      { id: 'uncategorized', label: translatePrism(this.localeCode, 'studioUncategorized') },
      { id: 'archived', label: translatePrism(this.localeCode, 'studioArchived') },
      ...this.state.folders.map(f => ({ id: f.id, label: f.name })),
    ]
    for (const flt of filters) {
      const fBtn = this.doc.createElement('button')
      fBtn.type = 'button'
      fBtn.className = 'ag-prism-studio-filter-btn'
      fBtn.setAttribute('aria-pressed', this.activeFolderFilter === flt.id ? 'true' : 'false')
      fBtn.textContent = flt.label
      fBtn.addEventListener('click', () => {
        this.activeFolderFilter = flt.id
        this.render()
      })
      filterRow.appendChild(fBtn)
    }
    panel.appendChild(filterRow)

    const folderCreateRow = this.doc.createElement('div')
    folderCreateRow.className = 'ag-prism-studio-folder-row'
    const folderInput = this.doc.createElement('input')
    folderInput.type = 'text'
    folderInput.className = 'ag-prism-studio-folder-input'
    folderInput.placeholder = translatePrism(this.localeCode, 'studioFolderPlaceholder')
    const folderAddBtn = this.doc.createElement('button')
    folderAddBtn.type = 'button'
    folderAddBtn.className = 'ag-prism-studio-folder-btn'
    const folderIcon = createAnimatedIconSvg(this.doc, 'folder-workspace', { size: 12 })
    /* v8 ignore next -- folder-workspace is always valid */
    if (folderIcon !== null) folderAddBtn.appendChild(folderIcon)
    folderAddBtn.appendChild(this.doc.createTextNode(translatePrism(this.localeCode, 'studioNewFolderBtn')))
    folderAddBtn.disabled = this.state.folders.length >= STUDIO_MAX_FOLDERS
    folderAddBtn.addEventListener('click', () => {
      this.createFolder(folderInput.value)
    })
    folderCreateRow.append(folderInput, folderAddBtn)
    panel.appendChild(folderCreateRow)
  }

  private findRowTitleElement(row: HTMLElement): HTMLElement | null {
    return (
      row.querySelector<HTMLElement>('[data-testid="session-title"], span[class*="title"]')
      ?? Array.from(row.children).find(
        (el): el is HTMLElement =>
          el.tagName === 'SPAN'
          && !/slot|time|action/i.test(el.className)
          && !el.classList.contains('ag-prism-row-actions'),
      )
      ?? null
    )
  }

  private enhanceSessionRows(sidebar: HTMLElement): void {
    const rows = Array.from(sidebar.querySelectorAll<HTMLElement>('[data-session-row]'))
    const q = this.searchQuery.trim().toLowerCase()

    for (const row of rows) {
      const sessionId = row.getAttribute('data-session-id') ?? ''
      const titleNode = this.findRowTitleElement(row) ?? row
      let orig = this.originalRowState.get(row)
      if (!orig) {
        orig = {
          title: titleNode.textContent,
          hidden: Boolean(row.hidden),
        }
        this.originalRowState.set(row, orig)
      }
      const origTitle = orig.title
      const custom = sessionId ? this.state.customTitles[sessionId] : undefined
      const effectiveTitle = custom || origTitle
      if (custom && titleNode !== row) {
        titleNode.textContent = custom
      } else if (!custom && titleNode !== row && titleNode.textContent !== origTitle) {
        titleNode.textContent = origTitle
      }

      const isArchived = Boolean(sessionId && this.state.archived[sessionId])
      const folderId = sessionId ? this.state.assignments[sessionId] : undefined
      const isPinned = Boolean(sessionId && this.state.pinned[sessionId])
      row.setAttribute('data-prism-pinned', isPinned ? 'true' : 'false')
      row.setAttribute('data-prism-archived', isArchived ? 'true' : 'false')

      let visible = true
      if (this.activeFolderFilter === 'archived') {
        visible = isArchived
      } else if (this.activeFolderFilter === 'uncategorized') {
        visible = !isArchived && !folderId
      } else if (this.activeFolderFilter === 'all') {
        visible = !isArchived
      } else {
        visible = !isArchived && folderId === this.activeFolderFilter
      }
      if (visible && q) {
        visible = effectiveTitle.toLowerCase().includes(q)
      }
      row.hidden = !visible

      if (sessionId) {
        this.syncRowActions(row, sessionId, effectiveTitle, isPinned, folderId ?? '')
      }
    }
  }

  private syncRowActions(
    row: HTMLElement,
    sessionId: string,
    effectiveTitle: string,
    isPinned: boolean,
    folderId: string,
  ): void {
    let ctrls = this.rowActionControls.get(row)
    if (!ctrls) {
      const actions = this.doc.createElement('span')
      actions.className = 'ag-prism-row-actions'

      const pinBtn = this.doc.createElement('button')
      pinBtn.type = 'button'
      pinBtn.className = 'ag-prism-row-action-btn'
      pinBtn.setAttribute('data-studio-action', 'pin')
      pinBtn.addEventListener('click', (ev) => {
        ev.stopPropagation()
        this.togglePin(sessionId)
      })

      const archBtn = this.doc.createElement('button')
      archBtn.type = 'button'
      archBtn.className = 'ag-prism-row-action-btn'
      archBtn.setAttribute('data-studio-action', 'archive')
      archBtn.addEventListener('click', (ev) => {
        ev.stopPropagation()
        this.toggleArchive(sessionId)
      })

      const renameBtn = this.doc.createElement('button')
      renameBtn.type = 'button'
      renameBtn.className = 'ag-prism-row-action-btn'
      renameBtn.setAttribute('data-studio-action', 'rename')
      renameBtn.addEventListener('click', (ev) => {
        ev.stopPropagation()
        const existingInput = actions.querySelector<HTMLInputElement>('.ag-prism-row-rename-input')
        if (existingInput) {
          existingInput.remove()
          return
        }
        const renameInput = this.doc.createElement('input')
        renameInput.type = 'text'
        renameInput.className = 'ag-prism-row-rename-input'
        renameInput.value = this.state.customTitles[sessionId] ?? effectiveTitle
        renameInput.setAttribute('aria-label', translatePrism(this.localeCode, 'studioRenameAction'))
        renameInput.addEventListener('click', (e) => { e.stopPropagation() })
        renameInput.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            e.stopPropagation()
            const nextVal = renameInput.value
            renameInput.remove()
            this.renameSession(sessionId, nextVal)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            renameInput.remove()
          }
        })
        actions.appendChild(renameInput)
        renameInput.focus()
      })

      const folderSelect = this.doc.createElement('select')
      folderSelect.className = 'ag-prism-row-folder-select'
      folderSelect.setAttribute('data-studio-action', 'assign-folder')
      folderSelect.setAttribute('aria-label', translatePrism(this.localeCode, 'studioAssignFolderAction'))
      folderSelect.addEventListener('click', (ev) => { ev.stopPropagation() })
      folderSelect.addEventListener('change', (ev) => {
        ev.stopPropagation()
        this.assignFolder(sessionId, folderSelect.value)
      })

      actions.append(pinBtn, archBtn, renameBtn, folderSelect)
      row.appendChild(actions)
      ctrls = { pinBtn, archBtn, renameBtn, folderSelect, folderSignature: '' }
      this.rowActionControls.set(row, ctrls)
    }

    const pinText = translatePrism(this.localeCode, isPinned ? 'studioUnpinAction' : 'studioPinAction')
    const archText = translatePrism(this.localeCode, 'studioArchiveAction')
    const renameText = translatePrism(this.localeCode, 'studioRenameAction')
    if (ctrls.pinBtn.textContent !== pinText) ctrls.pinBtn.textContent = pinText
    if (ctrls.archBtn.textContent !== archText) ctrls.archBtn.textContent = archText
    if (ctrls.renameBtn.textContent !== renameText) ctrls.renameBtn.textContent = renameText

    const folderSig = `${this.localeCode}|${this.state.folders.map(f => `${f.id}:${f.name}`).join(',')}`
    if (ctrls.folderSignature !== folderSig) {
      ctrls.folderSignature = folderSig
      ctrls.folderSelect.replaceChildren()
      const uncatOpt = this.doc.createElement('option')
      uncatOpt.value = ''
      uncatOpt.textContent = translatePrism(this.localeCode, 'studioUncategorized')
      ctrls.folderSelect.appendChild(uncatOpt)
      for (const f of this.state.folders) {
        const opt = this.doc.createElement('option')
        opt.value = f.id
        opt.textContent = f.name
        ctrls.folderSelect.appendChild(opt)
      }
    }
    if (ctrls.folderSelect.value !== folderId) {
      ctrls.folderSelect.value = folderId
    }
  }

  private renderLandingIfHero(): void {
    const hero = this.doc.querySelector<HTMLElement>('[data-phase="hero"], [data-testid="home-view"]')
    if (!hero) {
      this.landingEl?.remove()
      this.landingEl = null
      this.landingSignature = null
      return
    }
    if (!this.landingEl || !hero.contains(this.landingEl)) {
      this.landingEl?.remove()
      const card = this.doc.createElement('div')
      card.className = 'ag-prism-chat-landing'
      card.setAttribute('data-testid', 'prism-studio-chat-landing')
      hero.prepend(card)
      this.landingEl = card
      this.landingSignature = null
    }

    const hour = new Date().getHours()
    const greetingKey = hour < 12
      ? 'studioGreetingMorning'
      : (hour < 18 ? 'studioGreetingAfternoon' : 'studioGreetingEvening')
    const sig = `${this.localeCode}|${greetingKey}`
    if (this.landingSignature === sig) return
    this.landingSignature = sig

    const card = this.landingEl
    card.replaceChildren()

    const emblem = this.doc.createElementNS(SVG_NS, 'svg')
    emblem.setAttribute('viewBox', '0 0 24 24')
    emblem.setAttribute('width', '36')
    emblem.setAttribute('height', '36')
    emblem.setAttribute('aria-hidden', 'true')
    emblem.setAttribute('class', 'ag-prism-whale-mark')
    const path = this.doc.createElementNS(SVG_NS, 'path')
    path.setAttribute('d', WHALE_BODY_PATH)
    path.setAttribute('fill', 'currentColor')
    emblem.appendChild(path)
    card.appendChild(emblem)

    const heading = this.doc.createElement('h2')
    heading.className = 'ag-prism-chat-greeting'
    heading.textContent = translatePrism(this.localeCode, greetingKey)
    card.appendChild(heading)

    const sub = this.doc.createElement('p')
    sub.className = 'ag-prism-chat-subtitle'
    sub.textContent = translatePrism(this.localeCode, 'studioGreetingSubtitle')
    card.appendChild(sub)

    const chipsWrap = this.doc.createElement('div')
    chipsWrap.className = 'ag-prism-starter-chips'
    const starterKeys = [
      'studioStarterArchitecture',
      'studioStarterDebug',
      'studioStarterReview',
      'studioStarterExplain',
    ] as const
    for (const key of starterKeys) {
      const label = translatePrism(this.localeCode, key)
      const chip = this.doc.createElement('button')
      chip.type = 'button'
      chip.className = 'ag-prism-starter-chip'
      chip.textContent = label
      chip.addEventListener('click', () => {
        applyDraftToComposer(label, this.doc, true)
      })
      chipsWrap.appendChild(chip)
    }
    card.appendChild(chipsWrap)
  }

  private restoreRowsLosslessly(): void {
    for (const [row, orig] of this.originalRowState.entries()) {
      row.hidden = orig.hidden
      row.removeAttribute('data-prism-pinned')
      row.removeAttribute('data-prism-archived')
      const titleNode = this.findRowTitleElement(row)
      if (titleNode) {
        titleNode.textContent = orig.title
      }
      row.querySelectorAll('.ag-prism-row-actions').forEach((n) =>{  n.remove() })
      this.rowActionControls.delete(row)
    }
    this.originalRowState.clear()
  }
}
