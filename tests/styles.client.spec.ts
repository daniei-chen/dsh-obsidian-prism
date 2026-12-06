import { JSDOM } from 'jsdom'
import { describe, expect, it, vi } from 'vitest'
import { installPrismStyles } from '../src/theme/client/styles.ts'

describe('native Prism style lifetime', () => {
  it('mounts and removes the core and upstream bubble sheets together', () => {
    const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>')
    vi.stubGlobal('document', dom.window.document)
    const mounted: Array<() => void> = []
    const ctx = { effect: (effect: () => void | (() => void)) => { const cleanup = effect(); if (cleanup) mounted.push(cleanup) } }

    try {
      installPrismStyles(ctx as never)

      const sheets = [...dom.window.document.head.querySelectorAll<HTMLStyleElement>('style[data-plugin-css^="@deepseek-ai/dsh-client-ui-prism/"]')]
      expect(sheets.map(sheet => sheet.dataset.pluginCss)).toEqual([
        '@deepseek-ai/dsh-client-ui-prism/prism-core.css',
        '@deepseek-ai/dsh-client-ui-prism/prism-user-bubbles.css',
        '@deepseek-ai/dsh-client-ui-prism/prism-permission-icons.css',
      ])
      expect(mounted).toHaveLength(1)

      mounted[0]?.()
      expect(dom.window.document.head.querySelectorAll('style[data-plugin-css^="@deepseek-ai/dsh-client-ui-prism/"]')).toHaveLength(0)
    } finally {
      vi.unstubAllGlobals()
      dom.window.close()
    }
  })
})
