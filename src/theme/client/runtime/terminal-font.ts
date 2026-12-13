// SPDX-License-Identifier: GPL-3.0-only
// Glyph stacking adapted from RMvdesi / Obsidian Prism, vendor/custom-assets/terminal-font-sync.js
// at 6a8919dd41ee5db907692d79cbf7094f18787456. Copyright (C) 2026 RMvdesi.
// Modified 2026-12-13 to scope the rule to Harness sidebar terminals.

// xterm's DOM renderer can overlap glyphs when it tightens a cell. Keep the
// correction independent of family names, cell metrics and the terminal grid.
const GLYPH_STACK_CSS = `html[data-ag-cs-style] [data-sidebar-terminal] .xterm-rows span:is([style*="letter-spacing:-"],[style*="letter-spacing: -"]) {
  position: relative;
  z-index: 1;
}`

/** Feed from the existing settings and theme/change sync. Harness owns font application and fit. */
export class TerminalFontGlyphStyle {
  private style?: HTMLStyleElement
  private destroyed = false

  constructor(private readonly doc: Document) {}

  configure(enabled: boolean, terminalFamily: string | undefined): void {
    if (this.destroyed) return
    if (!enabled || !terminalFamily?.trim()) {
      this.style?.remove()
      this.style = undefined
      return
    }
    if (!this.style) {
      this.style = this.doc.createElement('style')
      this.style.setAttribute('data-prism-terminal-font', '')
      this.style.textContent = GLYPH_STACK_CSS
    }
    if (this.style.parentNode !== this.doc.head) this.doc.head.append(this.style)
  }

  destroy(): void {
    this.destroyed = true
    this.style?.remove()
    this.style = undefined
  }
}
