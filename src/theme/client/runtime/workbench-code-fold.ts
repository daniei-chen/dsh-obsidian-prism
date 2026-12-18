/** Stable native code-card parts used by the workbench fold controller. */
export interface NativeCodeBlockParts {
  banner: HTMLElement | null
  pre: HTMLPreElement
  actionHost: HTMLElement | null
}

function directElement(parent: Element | null, index: number): HTMLElement | null {
  const child = parent?.children.item(index)
  return child instanceof HTMLElement ? child : null
}

function hasNativeAction(host: HTMLElement | null): boolean {
  return host !== null && host.querySelector('button:not(.ag-cs-code-fold-btn)') !== null
}

/**
 * Resolve the native `.md-code-block` banner/content contract first, then
 * tolerate the simple banner/PRE fixture shape used by older Harness builds.
 * Code nodes and copy/wrap actions remain native-owned.
 */
export function resolveNativeCodeBlockParts(block: HTMLElement): NativeCodeBlockParts | null {
  // A code preview can contain another .md-code-block. Resolve only the PRE
  // whose nearest code-card owner is this block so the outer card never borrows
  // the nested card's content, line count, or actions.
  const pre = [...block.querySelectorAll<HTMLPreElement>('[data-code-block-content] pre, pre')]
    .find(candidate => candidate.closest('.md-code-block') === block || candidate.closest('.md-code-block') === null)
  if (pre === undefined) return null

  const first = block.firstElementChild
  const banner = first instanceof HTMLElement && first !== pre ? first : null
  const nativeBanner = banner?.querySelector<HTMLElement>('[data-code-block-banner]')
    ?? (banner?.matches('[data-code-block-banner]') ? banner : null)

  let actionHost = directElement(nativeBanner, (nativeBanner?.children.length ?? 1) - 1)
  if (!hasNativeAction(actionHost)) {
    actionHost = directElement(directElement(banner, 0), (directElement(banner, 0)?.children.length ?? 1) - 1)
  }
  if (!hasNativeAction(actionHost)) {
    actionHost = banner?.querySelector<HTMLElement>('button:not(.ag-cs-code-fold-btn)')?.parentElement ?? null
  }
  if (!hasNativeAction(actionHost)) actionHost = null

  return { banner, pre, actionHost }
}

/** Rich PRE cards use a direct DIV shell and must opt out of plain PRE styling. */
export function isRichCodePre(pre: HTMLPreElement): boolean {
  return [...pre.children].some(child => child.tagName === 'DIV')
}

/** Count display lines in code text without retaining the source string. */
export function countCodeLines(text: string): number {
  if (text.length === 0) return 0
  const trimmed = text.endsWith('\n') ? text.slice(0, -1) : text
  if (trimmed.length === 0) return 0
  return trimmed.split('\n').length
}

/** Prefer explicit native line nodes; fall back to newline-delimited code text. */
export function countNativeCodeLines(pre: HTMLPreElement): number {
  return pre.querySelectorAll('.code-line').length || countCodeLines(pre.textContent ?? '')
}
