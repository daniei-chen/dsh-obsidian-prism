import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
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
        '@deepseek-ai/dsh-client-ui-prism/prism-workbench.css',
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

describe('mascot peek and native scroll-to-bottom yield CSS contracts', () => {
  const css = readFileSync(resolve(import.meta.dirname, '../src/theme/client/styles/prism-core.css'), 'utf8')

  function ruleBody(selector: string) {
    const index = css.indexOf(selector)
    expect(index, `Missing selector: ${selector}`).toBeGreaterThanOrEqual(0)
    const open = css.indexOf('{', index)
    const close = css.indexOf('}', open)
    expect(open).toBeGreaterThan(index)
    expect(close).toBeGreaterThan(open)
    return css.slice(open + 1, close).replace(/\s+/g, ' ').trim()
  }

  it('keeps peek-mode clipping, child pointer passthrough and actor shadow suppression', () => {
    const stage = ruleBody('html[data-ag-cs-style] .ag-cs-mascot-stage[data-ag-mascot-peek="1"] {')
    expect(stage).toContain('z-index: 8 !important;')
    expect(stage).toContain('pointer-events: none !important;')
    expect(stage).toContain('opacity: 0.85;')
    expect(stage).toContain('clip-path: inset(-48px -24px 8px -24px) !important;')

    const children = ruleBody('html[data-ag-cs-style] .ag-cs-mascot-stage[data-ag-mascot-peek="1"] :is(.ag-v2-mascot-actor, .ag-v2-mini-pile, .ag-v2-mini-crab-canvas, canvas) {')
    expect(children).toContain('pointer-events: none !important;')
    expect(children).toContain('cursor: default !important;')

    const shadow = ruleBody('html[data-ag-cs-style] .ag-cs-mascot-stage[data-ag-mascot-peek="1"] .ag-v2-mascot-actor::after {')
    expect(shadow).toContain('opacity: 0 !important;')
  })

  it('ghosts the stage for native scroll-to-bottom yield without styling the native control', () => {
    const stage = ruleBody('html[data-ag-cs-style] .ag-cs-mascot-stage[data-ag-mascot-sb-yield="1"] {')
    expect(stage).toContain('z-index: 8 !important;')
    expect(stage).toContain('pointer-events: none !important;')
    expect(stage).toContain('opacity: 0.34 !important;')

    const children = ruleBody('html[data-ag-cs-style] .ag-cs-mascot-stage[data-ag-mascot-sb-yield="1"] :is(.ag-v2-mascot-actor, .ag-v2-mini-pile, .ag-v2-mini-crab-canvas, canvas) {')
    expect(children).toContain('pointer-events: none !important;')
    expect(children).toContain('cursor: default !important;')

    expect(css).not.toMatch(/\.agy-scroll-bottom|\[data-scroll-to-bottom\]/)
  })

  it('orders peek and yield overrides after the upstream actor hit box and shadow rules', () => {
    const upstreamActor = css.indexOf('html[data-ag-cs-style] .ag-cs-mascot-stage[data-prism-upstream-mascot] .ag-v2-mascot-actor {')
    const upstreamShadow = css.indexOf('html[data-ag-cs-style] .ag-cs-mascot-stage[data-prism-upstream-mascot] .ag-v2-mascot-actor::after {')
    const peekActors = css.indexOf('html[data-ag-cs-style] .ag-cs-mascot-stage[data-ag-mascot-peek="1"] :is(')
    const peekShadow = css.indexOf('html[data-ag-cs-style] .ag-cs-mascot-stage[data-ag-mascot-peek="1"] .ag-v2-mascot-actor::after {')
    const yieldActors = css.indexOf('html[data-ag-cs-style] .ag-cs-mascot-stage[data-ag-mascot-sb-yield="1"] :is(')

    expect(upstreamActor).toBeGreaterThanOrEqual(0)
    expect(upstreamShadow).toBeGreaterThan(upstreamActor)
    expect(peekActors).toBeGreaterThan(upstreamActor)
    expect(peekShadow).toBeGreaterThan(upstreamShadow)
    expect(yieldActors).toBeGreaterThan(upstreamActor)
  })

  it('keeps the native model trigger name instead of letting a Prism glyph trigger compact mode', () => {
    const hiddenGlyph = ruleBody(
      'html[data-ag-prism-native][data-ag-cs-style] [data-slot="conversation.input.model"] button > .ag-cs-model-glyph {',
    )
    const nativeIcon = ruleBody(
      'html[data-ag-prism-native][data-ag-cs-style] [data-slot="conversation.input.model"] button > .ag-cs-model-glyph ~ svg {',
    )
    expect(hiddenGlyph).toContain('display: none !important;')
    expect(nativeIcon).toContain('visibility: visible !important;')
  })
})
