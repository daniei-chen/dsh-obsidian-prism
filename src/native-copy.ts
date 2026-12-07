/** Reversible Chinese product wording, restricted to native controls rather than conversation prose. */
import { NATIVE_ASSISTANT_PROSE } from './theme/client/runtime/mutation-scope.ts'

const CHROME = '[data-sidebar-root], [role="menu"], [role="dialog"], [data-settings-panel], [data-sidebar-right-guide], [data-composer-card], [data-phase="hero"] [data-prism-home-stack], [data-turn-process], [data-chat-running], [data-turn-tail] button[aria-haspopup="dialog"]'
const IGNORE = 'input, textarea, pre, code, svg, [data-file-path], [data-row-key^="session:"], [data-assistant-markdown], [data-message-bubble], [data-user-message], [data-chat-flow]'
const SKIP_SUBTREE = `input, textarea, [contenteditable="true"], pre, code, svg, [data-file-path], [data-assistant-markdown], [data-message-bubble], [data-user-message], [data-mascot-stage], [data-prism-seasonal-snow], ${NATIVE_ASSISTANT_PROSE}`
const ATTRS = ['title', 'aria-label', 'placeholder'] as const

function projectCopy(raw: string): string {
  // Paths and URLs can include a user-authored directory named 工作区.
  if (/[\\/:]/.test(raw)) return raw
  return raw.replaceAll('工作区', '项目').replaceAll('自动化任务', '自动化')
}

function readingCopy(raw: string, element: Element): string {
  if (element.closest('[data-turn-process], [data-chat-running]')) return raw
    .replace('已完成，用时', '用时').replace('已完成', '')
    .replaceAll('小时', 'h ').replaceAll('分', 'm ').replaceAll('秒', 's')
  if (element.closest('[data-turn-tail] button[aria-haspopup="dialog"]')) return raw
    .replace(/^用量\s*/, '').replace(/([0-9])([KM])(?=\s*tok)/g, (_, number: string, unit: string) => `${number}${unit.toLowerCase()}`)
    .replace(/\btok\b/g, 'toks')
  if (element.closest('[data-slot="conversation.input.permission"], [role="menu"]')) {
    raw = raw.replaceAll('仅可查看', '仅可读').replaceAll('工作区内修改', '项目内')
      .replaceAll('项目内修改', '项目内').replaceAll('完全权限', '完全访问')
  }
  return projectCopy(raw)
}

function sidebarTime(raw: string): string {
  if (raw.trim() === '刚刚') return 'now'
  return raw.replace(/^(\s*\d+)\s*(分钟|小时|天|周)(前)?\s*$/, (_, number: string, unit: string) => `${number}${({ 分钟: 'M', 小时: 'H', 天: 'D', 周: 'W' } as Record<string, string>)[unit]}`)
}

/** Retains the host's latest copy for rollback; its observer batches native re-renders. */
export class NativeChromeCopy {
  private observer: MutationObserver | undefined
  private frame = 0
  private readonly pending = new Set<Node>()
  private detached = false
  private readonly texts = new Map<Text, { original: string; applied: string }>()
  private readonly attributes = new Map<Element, Map<string, { original: string; applied: string }>>()

  constructor(private readonly doc: Document) {}

  /** @param enabled - Whether the native Chinese UI should use project wording. */
  configure(enabled: boolean): void {
    if (!enabled) { this.destroy(); return }
    if (this.observer !== undefined) return
    this.observer = new MutationObserver(records => {
      for (const record of records) {
        const element = record.target.nodeType === 1 ? record.target as Element : record.target.parentElement
        if (element?.closest(SKIP_SUBTREE)) continue
        if (record.type === 'childList') {
          this.detached ||= record.removedNodes.length > 0
          for (const node of record.addedNodes) this.pending.add(node)
        } else if (record.type === 'characterData') {
          if ((record.target as Text).data !== this.texts.get(record.target as Text)?.applied) this.pending.add(record.target)
        } else if (record.attributeName !== null && element
          && element.getAttribute(record.attributeName) !== this.attributes.get(element)?.get(record.attributeName)?.applied) {
          this.pending.add(element)
        }
      }
      if (this.pending.size === 0 && !this.detached) return
      if (this.frame) return
      this.frame = this.doc.defaultView!.requestAnimationFrame(() => {
        this.frame = 0
        const roots = [...this.pending].filter(node => {
          for (let parent = node.parentNode; parent; parent = parent.parentNode) if (this.pending.has(parent)) return false
          return true
        })
        this.pending.clear()
        this.sync(roots)
      })
    })
    this.observer.observe(this.doc.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: [...ATTRS] })
    this.sync()
  }

  private sync(roots: readonly Node[] = [this.doc.body]): void {
    if (this.detached) {
      this.detached = false
      for (const [node, value] of this.texts) if (!node.isConnected) {
        if (node.data === value.applied) node.data = value.original
        this.texts.delete(node)
      }
      for (const [node, values] of this.attributes) if (!node.isConnected) {
        for (const [attr, value] of values) if (node.getAttribute(attr) === value.applied) node.setAttribute(attr, value.original)
        this.attributes.delete(node)
      }
    }
    for (const root of roots) {
      if (!root.isConnected) continue
      const rootElement = root.nodeType === 1 ? root as Element : root.parentElement
      if (!rootElement || rootElement.closest(SKIP_SUBTREE)) continue
      const walker = this.doc.createTreeWalker(root, 5, {
        acceptNode: node => node.nodeType === 1 && (node as Element).matches(SKIP_SUBTREE) ? 2 : 1,
      })
      let node: Node | null = root
      while (node) {
        const element = node.nodeType === 1 ? node as Element : node.parentElement
        const row = element?.closest('[data-row-key^="session:"]')
        const restingTime = row && element?.matches('span') && element.parentElement?.tagName === 'SPAN'
          && element.parentElement.parentElement === row
        const processChrome = element?.closest('[data-turn-process], [data-chat-running], [data-turn-tail] button[aria-haspopup="dialog"]')
        if (element?.closest(CHROME) && ((!element.closest(IGNORE) || processChrome) || restingTime)) {
          if (node.nodeType === 3) {
            const text = node as Text
            const applied = restingTime ? sidebarTime(text.data) : readingCopy(text.data, element)
            if (applied !== text.data) {
              this.texts.set(text, { original: text.data, applied })
              text.data = applied
            }
          } else if (node.nodeType === 1) {
            for (const attr of ATTRS) {
              const original = element.getAttribute(attr)
              if (original === null) continue
              const applied = readingCopy(original, element)
              if (original === applied) continue
              let values = this.attributes.get(element)
              if (values === undefined) { values = new Map(); this.attributes.set(element, values) }
              values.set(attr, { original, applied })
              element.setAttribute(attr, applied)
            }
          }
        }
        node = walker.nextNode()
      }
    }
  }

  /** Restore only copy still owned by this adapter and disconnect observation. */
  destroy(): void {
    this.observer?.disconnect(); this.observer = undefined
    if (this.frame) this.doc.defaultView?.cancelAnimationFrame(this.frame)
    this.frame = 0
    this.pending.clear(); this.detached = false
    for (const [text, value] of this.texts) if (text.data === value.applied) text.data = value.original
    for (const [element, values] of this.attributes) for (const [attr, value] of values) {
      if (element.getAttribute(attr) === value.applied) element.setAttribute(attr, value.original)
    }
    this.texts.clear(); this.attributes.clear()
  }
}
