/** Incremental, non-mutating link highlighting for the Harness transcript. */

/** Native prose roots and compatible standalone message surfaces. */
export const OMNI_PROSE = '[data-assistant-markdown], [data-user-bubble], [data-message-id], .prose'

/** Subtrees owned by other controls or rendered outside the prose layer. */
export const OMNI_EXCLUDED = [
  'a', 'button', 'input', 'textarea', 'select', '[contenteditable]:not([contenteditable="false"])',
  'pre', 'script', 'style', 'svg', '[data-ref-chip]', '.ag-cs-inline-diff-card',
  '.ag-omni-autolink', '.ag-omni-menu', '.ag-cs-ctx-menu',
].join(',')

const LINE_SUFFIX = '(?:#L?\\d+(?:-(?:L)?\\d+)?|:\\d+(?::\\d+)?)?'
const TOKEN = new RegExp(
  '(?:https?:\\/\\/[^\\s<>"\'`)\\]]+|file:\\/\\/\\/[^\\s<>"\'`)\\]]+|(?<![A-Za-z0-9_/.:-])localhost:\\d{1,5}(?:\\/[^\\s<>"\'`)\\]]*)?'
  + '|(?:[A-Za-z]:[\\\\/]|\\/(?:Users|home|var|opt|etc|Volumes|mnt|workspace|packages|src|apps)\\/)[^\\s<>"\'`)\\]:,;]+' + LINE_SUFFIX
  + '|(?<![A-Za-z0-9_/.:\\\\-])(?:[A-Za-z0-9_.-]+[\\\\/])+[A-Za-z0-9_.-]+\\.[A-Za-z][A-Za-z0-9]{0,9}' + LINE_SUFFIX + ')',
  'g',
)

/** Candidate target and its UTF-16 span in one text node. */
export interface OmniToken {
  start: number
  end: number
  value: string
}

const HIGHLIGHT_KEY = 'ag-omni-link'
const MAX_NODE_LENGTH = 32_768
const MAX_NODES_PER_SLICE = 200
const SLICE_MS = 4

/**
 * Find bare targets within one bounded prose text node.
 * @param text - The node's text.
 * @returns Target offsets and display values.
 */
export function omniTokens(text: string): OmniToken[] {
  if (text.length < 4 || text.length > MAX_NODE_LENGTH || !/[/:\\]/.test(text)) return []
  return Array.from(text.matchAll(TOKEN), match => ({
    start: match.index,
    end: match.index + match[0].length,
    value: match[0],
  }))
}

type HighlightRanges = Pick<Set<Range>, 'add' | 'delete'>
interface HighlightApi {
  CSS?: { highlights?: Pick<Map<string, HighlightRanges>, 'get' | 'set' | 'delete'> }
  Highlight?: new () => HighlightRanges
}

interface IndexedText {
  value: string
  links: Array<OmniToken & { range: Range }>
}

/** Indexes live native text and owns its CSS highlight registry entry. */
export class OmniHighlightIndex {
  private readonly indexed = new Map<Text, IndexedText>()
  // The queue is deduplicated by root. Removed subtrees must traverse even excluded descendants.
  private readonly work = new Map<Node, boolean>()
  private cursor: { root: Node; walker: TreeWalker } | undefined
  private timer: number | undefined
  private registered = false

  constructor(
    private readonly doc: Document,
    private readonly win: Window,
    private readonly registry: NonNullable<NonNullable<HighlightApi['CSS']>['highlights']>,
    private readonly highlight: HighlightRanges,
  ) {}

  /** Queue prose already mounted when the controller attaches. */
  scanDocument(): void {
    for (const root of this.doc.querySelectorAll(OMNI_PROSE)) {
      if (!root.parentElement?.closest(OMNI_PROSE)) this.work.set(root, false)
    }
    if (this.timer === undefined) this.drain()
  }

  /**
   * Queue changed text and affected subtrees.
   * @param records - The native mutation batch.
   */
  onMutations(records: readonly MutationRecord[]): void {
    for (const record of records) {
      if (record.type === 'characterData') {
        if (record.target.parentElement?.closest(OMNI_PROSE)) this.queue(record.target, false)
        continue
      }
      const parent = record.target instanceof Element ? record.target : record.target.parentElement
      const insideProse = Boolean(parent?.closest(OMNI_PROSE))
      if (record.type === 'attributes') {
        if (insideProse) this.queue(record.target, true)
        continue
      }
      for (const root of record.removedNodes) {
        const active = this.cursor
        if (active && root.contains(active.walker.currentNode)) {
          this.cursor = undefined
          this.queue(active.root, true)
        }
        if (insideProse || root instanceof Element && (root.matches(OMNI_PROSE) || root.querySelector(OMNI_PROSE))) {
          this.queue(root, true)
        }
      }
      if (parent?.closest(OMNI_EXCLUDED)) continue
      for (const root of record.addedNodes) {
        if (insideProse || root instanceof Element && root.matches(OMNI_PROSE)) this.queue(root, false)
        else if (root instanceof Element) {
          for (const prose of root.querySelectorAll(OMNI_PROSE)) {
            if (!prose.parentElement?.closest(OMNI_PROSE)) this.queue(prose, false)
          }
        }
      }
    }
    this.schedule(60)
  }

  /**
   * Resolve a live range at the pointer.
   * @param node - The caret node.
   * @param offset - UTF-16 offset.
   * @returns The target, if still current.
   */
  targetAt(node: Node, offset: number): string | null {
    if (!(node instanceof Text) || !this.eligible(node)) return null
    const entry = this.indexed.get(node)
    if (!entry || node.data !== entry.value) return null
    return entry.links.find(link => link.range.startContainer === node && offset >= link.start && offset <= link.end)?.value ?? null
  }

  /** Cancel pending work and clear the owned highlight, index and DOM references. */
  destroy(): void {
    if (this.timer !== undefined) this.win.clearTimeout(this.timer)
    this.timer = undefined
    this.cursor = undefined
    this.work.clear()
    for (const node of this.indexed.keys()) this.forget(node)
    this.syncRegistry()
  }

  private queue(node: Node, includeExcluded: boolean): void {
    if (node instanceof Text || node instanceof Element) this.work.set(node, includeExcluded || this.work.get(node) === true)
  }

  private schedule(delay: number): void {
    if (this.timer !== undefined || (!this.cursor && this.work.size === 0)) return
    this.timer = this.win.setTimeout(() => {
      this.timer = undefined
      this.drain()
    }, delay)
  }

  private drain(): void {
    const deadline = this.win.performance.now() + SLICE_MS
    for (let visited = 0; visited < MAX_NODES_PER_SLICE; visited++) {
      if (visited > 0 && this.win.performance.now() >= deadline) break
      if (this.cursor) {
        const next = this.cursor.walker.nextNode()
        if (next instanceof Text) this.update(next)
        if (next === null) this.cursor = undefined
        continue
      }
      const item = this.work.entries().next()
      if (item.done) break
      const [root, includeExcluded] = item.value
      this.work.delete(root)
      if (root instanceof Text) this.update(root)
      else if (includeExcluded || root instanceof Element && root.isConnected && !root.closest(OMNI_EXCLUDED)) {
        // Yield on elements too, so a large sequence of empty prose nodes has the same work limit.
        const walker = this.doc.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
          acceptNode: node => !includeExcluded && node instanceof Element && node.matches(OMNI_EXCLUDED)
            ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
        })
        this.cursor = { root, walker }
      }
    }
    this.syncRegistry()
    this.schedule(8)
  }

  private eligible(node: Text): boolean {
    const parent = node.parentElement
    return node.isConnected && !!parent?.closest(OMNI_PROSE) && !parent.closest(OMNI_EXCLUDED)
  }

  private update(node: Text): void {
    if (!this.eligible(node)) {
      this.forget(node)
      return
    }
    const value = node.data
    const old = this.indexed.get(node)
    if (old?.value === value && old.links.every(link => link.range.startContainer === node
      && link.range.endContainer === node && link.range.startOffset === link.start && link.range.endOffset === link.end)) return
    this.forget(node)
    const tokens = omniTokens(value)
    if (tokens.length === 0) return
    const links = tokens.map((token) => {
      const range = this.doc.createRange()
      range.setStart(node, token.start)
      range.setEnd(node, token.end)
      this.highlight.add(range)
      return { ...token, range }
    })
    this.indexed.set(node, { value, links })
  }

  private forget(node: Text): void {
    const old = this.indexed.get(node)
    if (!old) return
    for (const link of old.links) this.highlight.delete(link.range)
    this.indexed.delete(node)
  }

  private syncRegistry(): void {
    if (this.indexed.size > 0) {
      if (!this.registered) this.registry.set(HIGHLIGHT_KEY, this.highlight)
      this.registered = true
    } else if (this.registered) {
      if (this.registry.get(HIGHLIGHT_KEY) === this.highlight) this.registry.delete(HIGHLIGHT_KEY)
      this.registered = false
    }
  }
}

/**
 * Create an index when the browser can paint custom ranges.
 * @param doc - Transcript document.
 * @param win - Its window.
 * @returns The index, if supported.
 */
export function createOmniHighlightIndex(doc: Document, win: Window): OmniHighlightIndex | undefined {
  const api = win as unknown as HighlightApi
  const registry = api.CSS?.highlights
  if (!registry || typeof api.Highlight !== 'function') return undefined
  return new OmniHighlightIndex(doc, win, registry, new api.Highlight())
}
