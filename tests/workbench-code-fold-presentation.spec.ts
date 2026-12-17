// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'
import { WorkbenchEnhancer } from '../src/theme/client/runtime/workbench-enhancer.ts'
import {
  countNativeCodeLines,
  isRichCodePre,
  resolveNativeCodeBlockParts,
} from '../src/theme/client/runtime/workbench-code-fold.ts'

function nativeCodeBlock(lines = 52): HTMLElement {
  const block = document.createElement('div')
  block.className = 'md-code-block'
  block.innerHTML = `
    <div class="banner-wrap">
      <div data-code-block-banner>
        <div class="heading"><span>typescript</span></div>
        <div class="actions"><button type="button">Copy</button></div>
      </div>
    </div>
    <div data-code-block-content><pre><code></code></pre></div>`
  block.querySelector('code')!.textContent = Array.from({ length: lines }, (_, index) => `line ${index}`).join('\n')
  return block
}

describe('native code-fold presentation helpers', () => {
  let controller: WorkbenchEnhancer

  beforeEach(() => {
    document.body.replaceChildren()
    controller = new WorkbenchEnhancer(DEFAULT_PRISM_SETTINGS, 'en', document, window)
  })

  afterEach(() => {
    controller.destroy()
    vi.restoreAllMocks()
  })

  it('uses stable native banner/content markers and keeps copy controls intact', () => {
    const block = nativeCodeBlock()
    const parts = resolveNativeCodeBlockParts(block)!
    expect(parts.banner).toBe(block.firstElementChild)
    expect(parts.pre).toBe(block.querySelector('pre'))
    expect(parts.actionHost).toBe(block.querySelector('[data-code-block-banner] .actions'))
    expect(parts.actionHost!.querySelector('button')!.textContent).toBe('Copy')
    expect(countNativeCodeLines(parts.pre)).toBe(52)
  })

  it('adds data-lines, puts the owned action before native actions, and restores rich-PRE ownership', () => {
    const block = nativeCodeBlock()
    const pre = block.querySelector('pre')!
    const rich = document.createElement('div')
    rich.textContent = pre.textContent
    pre.replaceChildren(rich)
    document.body.appendChild(block)

    controller.attach()
    const actions = block.querySelector('[data-code-block-banner] .actions')!
    const fold = block.querySelector<HTMLButtonElement>('.ag-cs-code-fold-btn')!
    expect(actions.firstElementChild).toBe(fold)
    expect(fold.getAttribute('data-lines')).toBe('52')
    expect(fold.textContent).toBe('Fold (52 L)')
    expect(isRichCodePre(pre)).toBe(true)
    expect(pre.getAttribute('data-ag-cs-rich-pre')).toBe('1')

    controller.destroy()
    expect(pre.hasAttribute('data-ag-cs-rich-pre')).toBe(false)
    expect(block.querySelector('.ag-cs-code-fold-btn')).toBeNull()
    expect(actions.querySelector('button')!.textContent).toBe('Copy')
  })
})
