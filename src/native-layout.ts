import { NativePermissionIcons } from './native-permission-icons.ts'
import { NativeTabMotion } from './native-tab-motion.ts'
import { isAssistantTranscriptChurn, mutationElement } from './theme/client/runtime/mutation-scope.ts'

/** Reversible DOM markers for the shipped Harness shell. Native buttons and React owners remain in place. */
export class NativePrismLayout {
  private observer: MutationObserver | undefined
  private frame = 0
  private enabled = false
  private singleTurnRail: HTMLElement | undefined
  private singleTurnTarget: HTMLElement | undefined
  private permissionHint: HTMLElement | undefined
  private locale = 'zh-CN'
  private permissionTone = 'off'
  private readonly permissionIcons: NativePermissionIcons
  private readonly tabMotion: NativeTabMotion
  private animateTabs = false
  private readonly originals = new Map<Element, Map<string, string | null>>()

  constructor(private readonly doc: Document, private readonly openAutoReview?: () => void) {
    this.permissionIcons = new NativePermissionIcons(doc)
    this.tabMotion = new NativeTabMotion(doc)
  }

  /** Activate layout markers only while Prism is enabled. @param enabled - Confirmed plugin preference. */
  configure(enabled: boolean, viewCount = 12, locale = 'zh-CN', permissionTone = 'off', animateTabs = false): void {
    this.enabled = enabled
    this.animateTabs = animateTabs
    if (!animateTabs) this.tabMotion.clear()
    this.locale = locale
    this.permissionTone = permissionTone
    if (!enabled) { this.clear(); return }
    this.stamp(this.doc.documentElement, 'data-ag-prism-native', '1')
    this.doc.documentElement.style.setProperty('--prism-native-view-count', String(viewCount))
    this.observer ??= new MutationObserver(records => {
      if (records.every(record => isAssistantTranscriptChurn(record)
        || record.attributeName === 'd' && !mutationElement(record)?.closest('[data-slot="conversation.input.permission"], [role="menu"]'))) return
      if (this.frame !== 0) return
      this.frame = this.doc.defaultView!.requestAnimationFrame(() => { this.frame = 0; this.sync() })
    })
    this.observer.observe(this.doc.body, { childList: true, subtree: true, attributes: true,
      attributeFilter: ['data-phase', 'data-content-phase', 'aria-selected', 'd'] })
    this.sync()
  }

  private stamp(element: Element, key: string, value: string): void {
    let attributes = this.originals.get(element)
    if (attributes === undefined) { attributes = new Map(); this.originals.set(element, attributes) }
    if (!attributes.has(key)) attributes.set(key, element.getAttribute(key))
    if (element.getAttribute(key) !== value) element.setAttribute(key, value)
  }

  private sync(): void {
    if (!this.enabled) return
    if (this.animateTabs) this.tabMotion.sync()
    this.permissionIcons.sync(this.permissionTone === 'duotone')
    for (const [element, attributes] of this.originals) if (!element.isConnected) {
      for (const [key, value] of attributes) {
        if (value === null) element.removeAttribute(key)
        else element.setAttribute(key, value)
      }
      this.originals.delete(element)
    }
    for (const slot of this.doc.querySelectorAll('[data-slot="main.conversation"]')) {
      // Slot wrappers use display:contents; the main panel survives session routes.
      const surface = slot.parentElement?.parentElement
      if (surface) this.stamp(surface, 'data-prism-conversation-surface', '')
    }
    for (const bar of this.doc.querySelectorAll('[data-slot="conversation.composer.bar"]')) {
      const stack = bar.parentElement
      if (stack === null || stack.querySelector('[data-slot="conversation.hero.brand.mark"]') === null) continue
      this.stamp(stack, 'data-prism-home-stack', '')
      const heading = stack.firstElementChild
      if (heading?.querySelector('[data-slot="conversation.hero.brand.mark"]')) this.stamp(heading, 'data-prism-original-greeting', '')
    }
    const input = this.doc.querySelector('[data-composer-card]')
    const sidebar = this.doc.querySelector('[data-sidebar-root]')
    for (const flow of this.doc.querySelectorAll('[data-conversation-scroll] [data-chat-flow]')) {
      // rc.5's tail control is an unmarked sibling of the native reading root.
      // Match its structure and icon rather than its translated accessible label.
      const tailSlot = flow.parentElement?.parentElement?.nextElementSibling
      const tail = tailSlot?.querySelector(':scope > button[aria-label]')
      if (tail?.querySelector('[data-icon="dsw-icon-chevron-down-outline-regular"]')) {
        this.stamp(tailSlot!, 'data-prism-tail-slot', '')
        this.stamp(tail, 'data-scroll-to-bottom', '')
        this.stamp(tail, 'data-prism-scroll-native', '')
        this.stamp(tail, 'data-ag-cs-prism-box', '1')
        this.stamp(tail, 'data-ag-cs-prism-reflect', 'bottom')
      }
    }
    for (const root of this.doc.querySelectorAll('[data-composer-overlay] [data-approval-key]')) {
      const card = root.firstElementChild
      if (!card) continue
      this.stamp(card, 'data-prism-top-card', '')
      this.stamp(card, 'data-ag-cs-prism-box', '1')
      this.stamp(card, 'data-ag-cs-prism-reflect', 'bottom')
    }
    // Informational composer notices have a stable semantic role in the native skeleton.
    const inputRoot = input?.parentElement
    for (const notice of inputRoot?.querySelectorAll(':scope > [role="status"]') ?? []) {
      this.stamp(notice, 'data-prism-top-card', '')
      this.stamp(notice, 'data-ag-cs-prism-box', '1')
      this.stamp(notice, 'data-ag-cs-prism-reflect', 'bottom')
    }
    // The trailing slot owns Prism's running status. Hide the native leading
    // status seat for every session so titles stay aligned as activity changes.
    for (const row of sidebar?.querySelectorAll('[data-row-key^="session:"]') ?? []) {
      const leading = row.firstElementChild
      if (leading?.tagName === 'SPAN') this.stamp(leading, 'data-prism-session-leading', '')
    }
    for (const button of sidebar?.querySelectorAll('button[aria-keyshortcuts]') ?? []) {
      if (button.getAttribute('aria-keyshortcuts') === 'Control+Alt+N' && !button.closest('[data-row-key]') && !button.querySelector('[data-slot="sidebar.brand.mark"]')) {
        this.stamp(button, 'data-sidebar-new-session', '')
        const navigation = button.closest('[data-slot="sidebar.session.action"]')?.parentElement?.nextElementSibling
        if (navigation) this.stamp(navigation, 'data-prism-nav-scrollport', '')
      }
    }
    // The native shell lets its combined app-nav/project region become a second
    // scrollport when the tree grows. Keep the native app links and project
    // heading in that region, but constrain scrolling to the project list itself.
    const directory = sidebar?.querySelector('[data-sidebar-scrollport]')
    const projectRoot = sidebar?.querySelector('[data-sidebar-workspaces]')
    const projectHeader = projectRoot?.querySelector('[data-sidebar-workspace-header]')
    for (const group of projectHeader?.children ?? []) {
      // Fade the native search/action seats, not their layout or handlers. Slot
      // contributions (including open project pickers) remain host-owned.
      if (!group.hasAttribute('data-slot') && group.querySelector('button')) {
        this.stamp(group, 'data-prism-project-controls', '')
      }
    }
    const projectPane = projectRoot?.parentElement?.parentElement
    const appNavigation = directory?.querySelector(':scope > nav')
    if (directory && appNavigation && projectRoot && projectPane?.parentElement === directory) {
      this.stamp(directory, 'data-prism-sidebar-pane-layout', '')
      this.stamp(appNavigation, 'data-prism-sidebar-fixed-navigation', '')
      this.stamp(projectPane, 'data-prism-sidebar-project-pane', '')
      this.stamp(projectRoot, 'data-prism-sidebar-project-root', '')
    }
    for (const guide of this.doc.querySelectorAll('[data-sidebar-right-guide], [data-prism-native-guide]')) {
      const surface = guide.closest('[data-dockkit-pane]')
      if (surface) this.stamp(surface, 'data-prism-guide-surface', '')
    }
    for (const tab of this.doc.querySelectorAll('[data-sidebar-right-tab]')) {
      const pane = tab.closest('[data-dockkit-pane]')
      if (pane) this.stamp(pane, 'data-prism-right-chrome', '')
    }
    for (const form of this.doc.querySelectorAll('[data-sidebar-right-tab] form')) {
      // The native browser has back/forward/reload controls followed by one address input.
      if (form.querySelector('input[spellcheck="false"]') && form.querySelectorAll('button').length >= 5) this.stamp(form, 'data-prism-browser-toolbar', '')
    }
    for (const menu of this.doc.querySelectorAll('[role="menu"][data-anchor-side="top"]')) {
      const labels = [...menu.querySelectorAll('[role="menuitem"]:not([data-prism-permission-unavailable] *)')].map(item => item.textContent?.trim() ?? '')
      if (!labels.some(label => /^(仅可查看|仅可读|Read.only)$/i.test(label))
        || !labels.some(label => /^(完全权限|完全访问|Full access)$/i.test(label))) continue
      this.stamp(menu, 'data-prism-permission-menu', '')
      if (labels.some(label => /自动审查|自動審查|Auto.?review/i.test(label))) {
        menu.querySelector('[data-prism-permission-unavailable]')?.remove()
        continue
      }
      if (this.permissionHint?.parentElement?.closest('[role="menu"]') === menu) continue
      const nativeItem = menu.querySelector('[role="menuitem"]')
      const viewport = nativeItem?.parentElement?.parentElement
      if (!nativeItem || !viewport) continue
      const row = this.doc.createElement('div')
      const item = nativeItem.cloneNode(true) as HTMLButtonElement
      const zh = this.locale.startsWith('zh')
      item.textContent = zh ? '自动审查' : 'Auto review'
      const hint = this.doc.createElement('small')
      hint.textContent = zh ? '去启用 ↗' : 'Enable ↗'
      item.append(hint)
      item.disabled = this.openAutoReview === undefined
      item.title = zh ? '打开 Harness 自动授权审查插件' : 'Open the Harness Auto Authorization Review plugin'
      item.addEventListener('click', () => { this.openAutoReview?.() })
      row.setAttribute('data-prism-permission-unavailable', '')
      row.append(item); viewport.append(row)
      this.permissionHint?.remove(); this.permissionHint = row
    }
    for (const list of this.doc.querySelectorAll('[data-trigger-menu] [role="listbox"]')) {
      this.stamp(list, 'data-prism-trigger-list', '')
      if (list.parentElement) this.stamp(list.parentElement, 'data-prism-trigger-menu', '')
      for (const item of list.querySelectorAll('[role="option"][id^="dsh-slash-option-command-"]')) {
        // Native command rows use icon/name/alias/description seats. Keep aliases
        // searchable by the native trigger, but omit the duplicate displayed language.
        const name = item.children[1]
        const alias = item.children[2]
        if (name) this.stamp(name, 'data-prism-command-name', '')
        if (alias) this.stamp(alias, 'data-prism-command-alias', '')
      }
    }
    for (let column = sidebar?.parentElement; column?.parentElement; column = column.parentElement) {
      if (column.parentElement.style.gridTemplateColumns !== '') {
        this.stamp(column, 'data-prism-sidebar-column', '')
        if (column.nextElementSibling) this.stamp(column.nextElementSibling, 'data-prism-center-column', '')
        break
      }
    }
    const submit = input?.querySelector('[data-composer-submit]')
    if (submit) {
      let footer = submit.parentElement
      while (footer !== null && footer.parentElement !== input) footer = footer.parentElement
      if (footer) this.stamp(footer, 'data-ag-cs-composer-footer', '1')
    }
    for (const tabs of this.doc.querySelectorAll('[data-conversation-tabs]')) {
      if (tabs.parentElement) this.stamp(tabs.parentElement, 'data-prism-tab-row', '')
      const header = tabs.closest('header')
      if (header) this.stamp(header, 'data-prism-compact-header', '')
      for (const tab of tabs.querySelectorAll('[role="tab"]')) {
        this.stamp(tab, 'tabindex', '-1')
        this.stamp(tab, 'aria-hidden', 'true')
      }
    }
    const users = [...this.doc.querySelectorAll<HTMLElement>('[data-chat-flow-kind="user"][data-chat-turn]')]
    for (const user of users) {
      this.stamp(user, 'data-user-message', '')
      // Upstream Prism styles and workbench modules use this semantic marker;
      // Harness exposes the same user bubble as data-message-bubble.
      const bubble = user.querySelector('[data-message-bubble]')
      if (bubble) this.stamp(bubble, 'data-user-bubble', '')
    }
    const nativeMarks = this.doc.querySelectorAll<HTMLElement>('[data-conversation-content] button[data-index][aria-label]')
    for (const mark of nativeMarks) {
      this.stamp(mark, 'data-prism-turn-mark', '')
      const rail = mark.closest('nav')
      if (rail) this.stamp(rail, 'data-prism-turn-rail', '')
    }
    if (nativeMarks.length > 0 || users.length === 0) {
      this.singleTurnRail?.remove(); this.singleTurnRail = undefined; this.singleTurnTarget = undefined
    } else if (!this.singleTurnRail?.isConnected || this.singleTurnTarget !== users[0]) {
      this.singleTurnRail?.remove()
      const user = users[0]!
      const content = user.closest('[data-conversation-content]')
      if (content) {
        const rail = this.doc.createElement('nav')
        rail.className = 'prism-round-rail'
        rail.setAttribute('data-prism-turn-rail', '')
        rail.setAttribute('aria-label', '会话轮次')
        const mark = this.doc.createElement('button')
        mark.type = 'button'
        mark.setAttribute('data-prism-turn-mark', '')
        mark.setAttribute('aria-label', `跳转到第 ${user.getAttribute('data-chat-turn')} 轮`)
        mark.setAttribute('aria-current', 'true')
        mark.title = mark.getAttribute('aria-label')!
        mark.addEventListener('click', () => user.scrollIntoView({ block: 'start', behavior: this.doc.documentElement.getAttribute('data-ag-cs-motion') === 'off' ? 'auto' : 'smooth' }))
        rail.appendChild(mark); content.appendChild(rail)
        this.singleTurnRail = rail
        this.singleTurnTarget = user
      }
    }
  }

  private clear(): void {
    this.tabMotion.clear()
    this.observer?.disconnect(); this.observer = undefined
    this.permissionIcons.destroy()
    if (this.frame !== 0) this.doc.defaultView?.cancelAnimationFrame(this.frame)
    this.frame = 0
    this.singleTurnRail?.remove(); this.singleTurnRail = undefined; this.singleTurnTarget = undefined
    this.permissionHint?.remove(); this.permissionHint = undefined
    this.doc.documentElement.style.removeProperty('--prism-native-view-count')
    for (const [element, attributes] of this.originals) for (const [key, value] of attributes) {
      if (value === null) element.removeAttribute(key)
      else element.setAttribute(key, value)
    }
    this.originals.clear()
  }

  /** Disconnect observation and restore every host attribute on unload. */
  destroy(): void { this.enabled = false; this.clear() }
}
