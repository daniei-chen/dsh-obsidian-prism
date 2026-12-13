// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { effortColor, ModelGlyphController } from '../src/theme/client/runtime/model-glyphs.ts'

afterEach(() => { document.body.replaceChildren() })

describe('native reasoning caption color', () => {
  const fixture = process.env.PRISM_UPSTREAM_SEGMENT_FIXTURE ?? process.env.PRISM_UPSTREAM_CHANNEL_FIXTURE ?? '.artifacts/upstream-prism-audit'
  it.skipIf(!existsSync(join(fixture, '.git')) && process.env.PRISM_REQUIRE_UPSTREAM_CHANNEL_FIXTURE !== '1')('matches all localized effort tokens from the pinned coexistence module', () => {
    const source = execFileSync('git', ['-C', fixture, 'show', '6a8919dd41ee5db907692d79cbf7094f18787456:vendor/effort-slider/slider-coexist.js'], { encoding: 'utf8' })
    const groups = source.match(/for \(const g of '([^']+)'\.split/)![1]!.split(';')
    const aliases = new Set<string>()
    for (const group of groups) {
      const [category, names] = group.split(':')
      const expected = category === 'thinking' ? 'high' : category === 'adaptive' ? 'auto' : category
      for (const label of names!.split('|')) {
        aliases.add(label)
        expect(effortColor('opaque', `（${label}）`), label).toBe(expected)
        expect(effortColor(label), label).toBe(expected)
      }
    }
    expect(aliases.size).toBe(58)
  })

  it.each([
    ['不推理', 'off'], ['極簡', 'minimal'], ['（低推理）', 'low'], ['(Low Thinking)', 'low'],
    ['中等思考', 'medium'], ['高強度', 'high'], ['超高思考', 'xhigh'], ['極限', 'max'], ['自適應', 'auto'],
  ])('recognizes the localized caption %s and preserves native ID precedence', (caption, color) => {
    expect(effortColor('opaque-id', caption)).toBe(color)
    expect(effortColor('high', caption)).toBe('high')
  })

  it('uses the effective tier only for the matching native caption and ignores previews in other seats', () => {
    document.body.innerHTML = ['a', 'b'].map(id => `<div data-slot="conversation.input.model"><button>
      <span><span data-provider-id="p" data-model-id="${id}">Flash</span></span><span>Custom</span></button></div>`).join('')
    const labels = document.querySelectorAll('button > span:last-child')
    const controller = new ModelGlyphController(document)
    try {
      controller.attach()
      document.dispatchEvent(new CustomEvent('dsh:prism:model-state', { detail: {
        current: { provider: 'p', model: 'a' }, preview: { provider: 'p', model: 'b' }, effectiveEffort: 'low',
        groups: [{ id: 'p', models: [{ id: 'a', reasoning: { efforts: [{ id: 'low', name: 'Custom' }] } }] }],
      } }))
      expect(labels[0]!.getAttribute('data-prism-effort-color')).toBe('low')
      expect(labels[1]!.getAttribute('data-prism-effort-color')).toBe('auto')
      labels[0]!.textContent = '（高推理）'
      controller.syncAll()
      expect(labels[0]!.getAttribute('data-prism-effort-color')).toBe('high')
      expect(labels[0]!.textContent).toBe('（高推理）')
    } finally { controller.destroy() }
  })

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
