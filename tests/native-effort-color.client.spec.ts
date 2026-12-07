// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { ModelGlyphController } from '../src/theme/client/runtime/model-glyphs.ts'

afterEach(() => { document.body.replaceChildren() })

describe('native reasoning caption color', () => {
  it('tracks the host caption in place, including text-node changes, and releases decoration on disable', async () => {
    document.body.innerHTML = `<div data-slot="conversation.input.model"><button>
      <svg data-model-brand-icon></svg><span><span data-provider-id="deepseek-account" data-model-id="flash">DeepSeek Flash</span></span><span>Max</span><svg></svg>
    </button></div>`
    const button = document.querySelector('button')!
    const caption = button.children[2] as HTMLElement
    const text = caption.firstChild!
    const controller = new ModelGlyphController(document)
    try {
      controller.attach()
      expect(caption.getAttribute('data-prism-effort-tier')).toBe('xhigh')
      expect(button.querySelectorAll('[data-prism-effort-tier]')).toHaveLength(1)
      expect(button.querySelector('.ag-cs-model-glyph')).toBeNull()
      text.nodeValue = 'Low'
      await new Promise(resolve => setTimeout(resolve, 30))
      expect(caption.getAttribute('data-prism-effort-tier')).toBe('low')
      expect(caption.firstChild).toBe(text)
      text.nodeValue = 'Max'
      await new Promise(resolve => setTimeout(resolve, 30))
      expect(caption.getAttribute('data-prism-effort-tier')).toBe('xhigh')
      controller.configure({ enabled: false, composerRestyle: true, accentTone: 'follow', reduceMotion: true })
      expect(caption.hasAttribute('data-prism-effort-tier')).toBe(false)
      expect(button.children[2]).toBe(caption)
      expect(caption.textContent).toBe('Max')
    } finally { controller.destroy() }
  })

  it('cleans captions removed by native rerenders without decorating a state indicator', () => {
    document.body.innerHTML = `<div data-slot="conversation.input.model"><button><span><span data-provider-id="a" data-model-id="b">Flash</span></span><span>Max</span><svg></svg></button></div>`
    const button = document.querySelector('button')!
    const caption = button.children[1]
    const controller = new ModelGlyphController(document)
    try {
      controller.attach()
      caption.remove(); controller.syncAll()
      expect(caption.hasAttribute('data-prism-effort-tier')).toBe(false)
      expect(button.querySelector('[data-prism-effort-tier]')).toBeNull()
    } finally { controller.destroy() }
  })
})
