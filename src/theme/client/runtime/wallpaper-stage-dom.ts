/** Native DOM adapter for the retained beta.10 wallpaper stage selectors. */
export function ensureWallpaperStage(root: HTMLElement): HTMLDivElement {
  for (const child of root.children) {
    if (child.tagName === 'DIV' && child.classList.contains('ag-prism-wp-stage')) return child as HTMLDivElement
  }
  const stage = root.ownerDocument.createElement('div')
  stage.className = 'ag-prism-wp-stage'
  stage.setAttribute('aria-hidden', 'true')
  root.prepend(stage)
  return stage
}
